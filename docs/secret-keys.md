# Secret keys of the live shop

For the owner. You need this once, when the live server is set up (Phase 2B). On your own computer nothing is needed: the fake
keys in `.env.example` are used by themselves.

The live shop needs three long random texts. The server refuses to start without them.

| Name                      | What it protects                                                                                             | If it is lost or changed                                                                                                                                                                                                                                                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `JWT_SECRET`              | Logins                                                                                                       | Everybody has to log in again                                                                                                                                                                                                                                                                                                                    |
| **`COOKIE_SECRET`**       | Logins, waiting messages, and everything the shop remembers about a phone number or email without storing it | Staff have to log in again, and waiting messages are lost, also the one that confirms a deleted account. **The shop also forgets:** which phones are blocked for COD, refused orders counted per phone, coupons already used by a phone, and limits on login codes. Links in messages already sent (guest orders, marketing emails) stop working |
| **`DATA_ENCRYPTION_KEY`** | PANs in the database                                                                                         | **PANs saved before can never be read again, not even from a backup**                                                                                                                                                                                                                                                                            |

**Never change `COOKIE_SECRET` once the shop is live**, unless somebody else may have seen it. If it has to be changed, block the bad phone
numbers again afterwards (admin page COD blocks). Keep a copy of it in your password manager too.

## Making and keeping `DATA_ENCRYPTION_KEY`

1. Make it once, on the server:

   ```bash
   openssl rand -hex 32
   ```

2. Put it into the server's `.env` file.
3. **Save a second copy in your password manager** (for example Bitwarden), named "Shiva Jewel DATA_ENCRYPTION_KEY". Do this
   before the first real order.
4. Never send it by WhatsApp or email, and never put it into GitHub or next to the database backups. Whoever has a backup _and_
   this key can read the PANs.
5. Never change it by yourself. If it may have been seen by somebody, ask for it to be replaced: a script has to encrypt the
   PANs again first.
