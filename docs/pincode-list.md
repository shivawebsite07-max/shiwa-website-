# The pincode list (Task 4.4)

The shop fills in city and state from the pincode with India Post's own list, kept in our database. It never asks
another company's service while a customer shops.

A new computer starts with a **sample of 10 pincodes** (110001, 110043, 122001, 160017, 201301, 302001, 400001, 560001,
600001, 700001). For all of India, load the full list once, and again every few months.

## Load the full list
1. Open <https://www.data.gov.in/resource/all-india-pincode-directory-till-last-month> in your browser. If the link has
   moved, search the site for "All India Pincode Directory till last month" (Department of Posts).
2. Download the **CSV** file. The site may ask what you need it for.
3. Put the file in the project folder and name it `pincode.csv`. Git ignores it: it is too big for the repository.
4. With the shop running (`pnpm dev:up`):
   ```bash
   pnpm pincodes:import pincode.csv
   ```
   It takes well under a minute and says how many pincodes were loaded; expect about 19,000.

The whole file is checked first. A cut-off file, missing columns or a state without a GST code changes nothing. Running
it again is safe. The database notes the file's name, its fingerprint (SHA-256) and when it was loaded
(`pincode_import`). On staging and production the sample is refused, so **the full list must be loaded before the shop takes
addresses there**.

## Source and licence
- Source: *All India Pincode Directory till last month*, Department of Posts, Ministry of Communications, on data.gov.in.
  Columns: circlename, regionname, divisionname, officename, pincode, officetype, delivery, district, statename, latitude,
  longitude. We keep office, pincode, delivery, district and state.
- Licence: Government Open Data License – India (GODL-India), as the site's footer says. It asks users to name provider,
  source and licence. **The live shop needs this line** (Phase 13, terms page):
  > Pincode data: All India Pincode Directory, Department of Posts, Government of India, data.gov.in, under the
  > Government Open Data License – India.
- Not checked yet: the licence's own text and the real file. Neither could be opened from Claude's build machine (the site
  asks robots to stay away, and the licence page answered "not found"). The importer follows the column names published
  on the file's page and was tried with a made-up file of the same size.
