import type { Sql } from "../../../lib/db"
import { readCoupons } from "../../../offers/coupons"
import { couponUses } from "../../../offers/facts"
import { couponConditions, couponLabel } from "../../../offers/rules"

/** Coupons with how often they were used (AD-08) */
export async function couponList(sql: Sql) {
  const [coupons, uses] = await Promise.all([readCoupons(sql, "all"), couponUses(sql)])
  return coupons.map((coupon) => ({
    id: coupon.promotion_id,
    code: coupon.code,
    title: coupon.title,
    label: couponLabel(coupon),
    conditions: couponConditions(coupon),
    active: coupon.active,
    listed: coupon.listed,
    starts_at: coupon.starts_at,
    ends_at: coupon.ends_at,
    total_limit: coupon.total_limit,
    ...(uses.get(coupon.promotion_id) ?? { orders: 0, paying: 0 }),
  }))
}
