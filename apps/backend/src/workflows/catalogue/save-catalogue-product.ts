/**
 * Creates or updates one product from a sheet row or the "Duplicate product" button (Task 3.3): product, sizes,
 * price, stock, photos, category and jewellery details. If any step fails, Medusa undoes the ones before it.
 */
import { readFile } from "node:fs/promises"
import type {
  CreateProductWorkflowInputDTO,
  UpdateProductWorkflowInputDTO,
  UpdateProductVariantWorkflowInputDTO,
  CreateProductVariantWorkflowInputDTO,
} from "@medusajs/framework/types"
import { MedusaError, Modules, ProductWorkflowEvents } from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  StepResponse,
  transform,
  when,
  WorkflowResponse,
  type WorkflowData,
} from "@medusajs/framework/workflows-sdk"
import {
  createAndLinkProductOptionsToProductWorkflow,
  createInventoryLevelsWorkflow,
  createProductsWorkflow,
  createProductVariantsWorkflow,
  emitEventStep,
  updateProductsWorkflow,
  updateProductVariantsWorkflow,
} from "@medusajs/medusa/core-flows"

import type { StagedImage } from "../../catalogue/import/compare"
import { changedColumns } from "../../catalogue/import/compare"
import {
  categoryKey,
  readCurrentProducts,
  type CurrentProduct,
  type ShopContext,
} from "../../catalogue/import/current"
import {
  SIZES,
  disclosureLineFor,
  sizeSuffix,
  variantSku,
  type ProductInput,
  type Size,
} from "../../lib/catalogue"
import { sqlFrom } from "../../lib/db"
import { toMedusaAmount } from "../../lib/money"
import { JEWELLERY_MODULE } from "../../modules/jewellery"
import type JewelleryModuleService from "../../modules/jewellery/service"
import type { ChangedBy } from "../../modules/jewellery/service"
import type { SaveDetailsInput } from "../../modules/jewellery/validation"
import { SKIP_MRP_CHECK } from "../hooks/catalogue-rules"
import { changeStockStep } from "./change-stock"
import { assertWithinMrpStep, saveJewelleryDetailsStep } from "./steps"

export type SaveProductInput = {
  wanted: ProductInput
  current: CurrentProduct | null
  staged: StagedImage[]
  publish: boolean
  by: ChangedBy
  shop: Omit<ShopContext, "categoryIds"> & { categoryId: string }
}

type ImagePayload = { id?: string; url?: string; metadata?: Record<string, unknown> }

/** Puts new photos in the file storage (R2). Photos the product already has are kept as they are. */
const uploadPhotosStep = createStep(
  "upload-photos",
  async (input: SaveProductInput, { container }) => {
    const files = container.resolve(Modules.FILE)
    const known = new Map(input.current?.images.map((image) => [image.name, image]) ?? [])
    const uploaded: string[] = []
    const images: (ImagePayload & { url: string })[] = []
    try {
      for (const name of input.wanted.images) {
        const old = known.get(name)
        const staged = input.staged.find((image) => image.name === name)
        if (old && (!staged || staged.sha256 === old.sha256)) {
          images.push({ id: old.id, url: old.url })
          continue
        }
        if (!staged) {
          throw new MedusaError(MedusaError.Types.NOT_FOUND, `Photo ${name} was not found`)
        }
        const file = await files.createFiles({
          filename: `products/${name}`,
          mimeType: staged.type,
          content: (await readFile(staged.file)).toString("base64"),
          access: "public",
        })
        uploaded.push(file.id)
        images.push({ url: file.url, metadata: { source_name: name, sha256: staged.sha256 } })
      }
    } catch (error) {
      // A step that fails halfway isn't undone by Medusa, so it tidies up itself
      if (uploaded.length) await files.deleteFiles(uploaded)
      throw error
    }
    return new StepResponse(images, uploaded)
  },
  async (uploaded, { container }) => {
    if (uploaded?.length) await container.resolve(Modules.FILE).deleteFiles(uploaded)
  },
)

/** Sizes, stock items and details as they are now, after the product was written. */
const readBackStep = createStep(
  "read-back",
  async (input: { productId: string }, { container }) => {
    const variants = await sqlFrom(container)<{
      id: string
      size: Size
      item: string
      levels: string[]
    }>(
      `select v.id, coalesce(d.size, (
                select ov.value from product_variant_option vo
                join product_option_value ov on ov.id = vo.option_value_id
                where vo.variant_id = v.id and ov.value = any(?) limit 1)) as size,
              inv.inventory_item_id as item,
              array(select location_id from inventory_level
                    where inventory_item_id = inv.inventory_item_id and deleted_at is null) as levels
       from product_variant v
       left join jewellery_variant_details d on d.variant_id = v.id
       join product_variant_inventory_item inv on inv.variant_id = v.id and inv.deleted_at is null
       where v.product_id = ? and v.deleted_at is null`,
      [SIZES, input.productId],
    )
    const jewellery = container.resolve<JewelleryModuleService>(JEWELLERY_MODULE)
    const [details] = await jewellery.listProductDetails({ product_id: input.productId })
    const variantDetails = await jewellery.listVariantDetails({ product_id: input.productId })
    return new StepResponse({ variants, details: details ?? null, variantDetails })
  },
)

const priceOf = (product: ProductInput) => [
  { amount: toMedusaAmount(product.pricePaise), currency_code: "inr" },
]

function variantInput(product: ProductInput, size: Size) {
  return {
    title: size,
    sku: variantSku(product.code, size, product.sizes.length),
    options: { Size: size },
    manage_inventory: true,
    // Made-to-order pieces can be ordered with no stock; everything else never oversells
    allow_backorder: product.madeToOrderDays !== null,
    variant_rank: SIZES.indexOf(size),
  }
}

export const saveCatalogueProductWorkflow = createWorkflow(
  "save-catalogue-product",
  (input: WorkflowData<SaveProductInput>) => {
    const images = uploadPhotosStep(input)

    const created = when("create-product", input, ({ current }) => !current).then(() => {
      const products = transform(
        { input, images },
        ({ input: { wanted, publish, shop }, images }): CreateProductWorkflowInputDTO[] => [
          {
            title: wanted.name,
            handle: wanted.handle,
            description: wanted.description,
            status: publish ? "published" : "draft",
            images,
            ...(images[0] ? { thumbnail: images[0].url } : {}),
            category_ids: [shop.categoryId],
            sales_channels: [{ id: shop.salesChannelId }],
            ...(shop.shippingProfileId ? { shipping_profile_id: shop.shippingProfileId } : {}),
            options: [{ title: "Size", values: wanted.sizes.map((s) => s.size) }],
            variants: wanted.sizes.map(({ size }) => ({
              ...variantInput(wanted, size),
              prices: priceOf(wanted),
            })),
          },
        ],
      )
      return createProductsWorkflow.runAsStep({ input: { products } })
    })

    const plan = transform({ input, images }, planUpdate)
    when("add-sizes", { plan }, ({ plan }) => plan.newSizes.length > 0).then(() => {
      createAndLinkProductOptionsToProductWorkflow.runAsStep({ input: plan.sizeOption })
      createProductVariantsWorkflow.runAsStep({ input: { product_variants: plan.newSizes } })
    })
    when("change-variants", { plan }, ({ plan }) => plan.variants.length > 0).then(() => {
      updateProductVariantsWorkflow.runAsStep({
        input: {
          product_variants: plan.variants,
          additional_data: { [SKIP_MRP_CHECK]: true },
        },
      })
    })
    when("change-product", { plan }, ({ plan }) => plan.products.length > 0).then(() => {
      updateProductsWorkflow.runAsStep({
        input: { products: plan.products, additional_data: { [SKIP_MRP_CHECK]: true } },
      })
    })

    const productId = transform(
      { input, created },
      ({ input, created }) => input.current?.productId ?? (created?.[0]?.id as string),
    )
    const now = readBackStep({ productId })
    const stock = transform({ input, now }, planStock)
    when("add-stock-levels", { stock }, ({ stock }) => stock.create.length > 0).then(() => {
      createInventoryLevelsWorkflow.runAsStep({ input: { inventory_levels: stock.create } })
    })
    when("change-stock-levels", { stock }, ({ stock }) => stock.update.length > 0).then(() => {
      changeStockStep(stock.update)
    })

    const details = transform({ input, now, productId }, planDetails)
    saveJewelleryDetailsStep(details)
    const variantIds = transform({ now }, ({ now }) => now.variants.map((v) => v.id))
    assertWithinMrpStep({ variantIds })
    // Also when only the jewellery details changed, so listings and pages are refreshed
    emitEventStep({
      eventName: ProductWorkflowEvents.UPDATED,
      data: transform({ productId }, ({ productId }) => [{ id: productId }]),
    })
    return new WorkflowResponse({ product_id: productId })
  },
)

type UpdatePlan = {
  products: (UpdateProductWorkflowInputDTO & { id: string })[]
  newSizes: CreateProductVariantWorkflowInputDTO[]
  variants: UpdateProductVariantWorkflowInputDTO[]
  sizeOption: {
    product_id: string
    update: { product_option_id: string; add: { value: string }[] }[]
  }
}

/** Only what differs from the shop. Empty for a new product. */
function planUpdate({
  input,
  images,
}: {
  input: SaveProductInput
  images: ImagePayload[]
}): UpdatePlan {
  const { current } = input
  if (!current) {
    return { products: [], newSizes: [], variants: [], sizeOption: { product_id: "", update: [] } }
  }
  const { wanted, shop } = input
  const before = current.product
  const changed = new Set<string>(changedColumns(before, wanted))
  const samePhotos =
    images.length === current.images.length &&
    images.every((image, i) => image.id === current.images[i]?.id)
  const product: UpdateProductWorkflowInputDTO & { id: string } = {
    id: current.productId,
    ...(changed.has("name") ? { title: wanted.name } : {}),
    ...(changed.has("handle") ? { handle: wanted.handle } : {}),
    ...(changed.has("description") ? { description: wanted.description } : {}),
    ...(changed.has("category") || changed.has("sub_category")
      ? { category_ids: [shop.categoryId, ...current.otherCategoryIds] }
      : {}),
    ...(input.publish && current.status !== "published" ? { status: "published" as const } : {}),
    ...(samePhotos ? {} : { images, thumbnail: (images[0]?.url ?? null) as string | null }),
  } as UpdateProductWorkflowInputDTO & { id: string }

  const have = new Set(current.variants.map((v) => v.size))
  const newSizes = wanted.sizes
    .filter((s) => !have.has(s.size))
    .map(({ size }): CreateProductVariantWorkflowInputDTO => ({
      ...variantInput(wanted, size),
      product_id: current.productId,
      prices: priceOf(wanted),
    }))
  const variants = current.variants.flatMap((variant): UpdateProductVariantWorkflowInputDTO[] => {
    const target = variantInput(wanted, variant.size)
    const update: UpdateProductVariantWorkflowInputDTO = {
      id: variant.id,
      ...(variant.sku !== target.sku ? { sku: target.sku } : {}),
      ...(variant.allowBackorder !== target.allow_backorder
        ? { allow_backorder: target.allow_backorder }
        : {}),
      ...(changed.has("selling_price_inr") ? { prices: priceOf(wanted) } : {}),
    }
    return Object.keys(update).length > 1 ? [update] : []
  })
  return {
    products: Object.keys(product).length > 1 ? [product] : [],
    newSizes,
    variants,
    sizeOption: {
      product_id: current.productId,
      update: [
        {
          product_option_id: current.sizeOptionId as string,
          add: newSizes.map((variant) => ({ value: variant.title })),
        },
      ],
    },
  }
}

type ReadBack = {
  variants: { id: string; size: Size; item: string; levels: string[] }[]
  details: ({ finish_plating: string; disclosure_line: string } & Record<string, unknown>) | null
  variantDetails: {
    variant_id: string
    colour: string | null
    weight_dg: number | null
    mrp_paise: number
  }[]
}

function planStock({ input, now }: { input: SaveProductInput; now: ReadBack }) {
  const { locationId } = input.shop
  const before = new Map(input.current?.product.sizes.map((s) => [s.size, s.stock]) ?? [])
  const rows = input.wanted.sizes.flatMap(({ size, stock }) => {
    const variant = now.variants.find((v) => v.size === size)
    return variant
      ? [{ size, stock, item: variant.item, exists: variant.levels.includes(locationId) }]
      : []
  })
  return {
    create: rows
      .filter((row) => !row.exists)
      .map((row) => ({
        inventory_item_id: row.item,
        location_id: locationId,
        stocked_quantity: row.stock,
      })),
    update: rows.flatMap((row) => {
      const change = row.stock - (before.get(row.size) ?? 0)
      return row.exists && change !== 0 ? [{ itemId: row.item, locationId, change }] : []
    }),
  }
}

function planDetails({
  input,
  now,
  productId,
}: {
  input: SaveProductInput
  now: ReadBack
  productId: string
}): { input: SaveDetailsInput; by: ChangedBy } {
  const { wanted, by } = input
  const old = now.details
  const mrpChanged = input.current?.product.mrpPaise !== wanted.mrpPaise
  // The owner may have written their own disclosure line; it stays unless the finish changes
  const keepLine = old && old.finish_plating === wanted.finish
  return {
    by,
    input: {
      product_id: productId,
      details: {
        product_code: wanted.code,
        variant_group: wanted.variantGroup,
        styles: wanted.styles,
        occasions: wanted.occasions,
        finish_plating: wanted.finish,
        base_metal: wanted.baseMetal,
        stones: wanted.stones,
        colours: wanted.colours,
        set_contents: wanted.setContents,
        net_quantity_text: wanted.netQuantity,
        weight_dg: wanted.weightDecigrams,
        dimensions_text: wanted.dimensions,
        closure: wanted.closure,
        anti_tarnish: wanted.antiTarnish,
        country_of_origin_code: wanted.country.code,
        maker_importer_name_address: wanted.makerImporter,
        hsn: wanted.hsn,
        gst_rate_bp: wanted.gstRateBp,
        disclosure_line: keepLine ? old.disclosure_line : disclosureLineFor(wanted.finish),
        returnable: wanted.returnable,
        made_to_order_days: wanted.madeToOrderDays,
        video_url: wanted.videoUrl,
        care_notes: wanted.careNotes,
        seo_title: wanted.seoTitle,
        seo_description: wanted.seoDescription,
        is_real_metal: false,
        // Not in the sheet: whatever the owner set in admin stays
        is_bestseller: (old?.is_bestseller as boolean | undefined) ?? false,
        featured_rank: (old?.featured_rank as number | null | undefined) ?? null,
        stock_buffer: (old?.stock_buffer as number | null | undefined) ?? null,
      },
      variants: now.variants.map((variant) => {
        const before = now.variantDetails.find((v) => v.variant_id === variant.id)
        return {
          variant_id: variant.id,
          code_suffix: wanted.sizes.length > 1 ? sizeSuffix(variant.size) : null,
          size: variant.size,
          colour: before
            ? before.colour
            : wanted.colours.length === 1
              ? (wanted.colours[0] ?? null)
              : null,
          mrp_paise: before && !mrpChanged ? Number(before.mrp_paise) : wanted.mrpPaise,
          weight_dg: before?.weight_dg ?? null,
        }
      }),
    },
  }
}

/** What the workflow needs, read fresh from the shop so an old preview can't overwrite newer data blindly. */
export async function prepareSave(
  container: Parameters<typeof sqlFrom>[0],
  shop: ShopContext,
  wanted: ProductInput,
): Promise<{ current: CurrentProduct | undefined; shop: SaveProductInput["shop"] }> {
  const current = (
    await readCurrentProducts(sqlFrom(container), shop.locationId, [wanted.code])
  ).get(wanted.code)
  if (current?.deleted) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `${wanted.code} belonged to a deleted product, and codes are never reused.`,
    )
  }
  const categoryId = shop.categoryIds.get(categoryKey(wanted.category, wanted.subCategory) ?? "")
  if (!categoryId) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `The category "${wanted.category} / ${wanted.subCategory}" is missing in the shop. Run: pnpm db:seed`,
    )
  }
  const { salesChannelId, locationId, shippingProfileId } = shop
  return { current, shop: { salesChannelId, locationId, shippingProfileId, categoryId } }
}
