# Glossary

Payment terms used in the code, explained in plain language.

| Term | What it is | Where it shows up in the code |
|---|---|---|
| **Pix** | The Central Bank's instant payment: the money arrives in seconds, 24/7. [Learn more](https://www.bcb.gov.br/estabilidadefinanceira/pix) | `PixService`, `POST /api/pix/transfers` |
| **Pix key** | An "alias" of the account (CPF/CNPJ, email, phone or random key). The sender only needs the key, not the branch and account. | `PixKey`, `PixKeyValue` |
| **MDR** | *Merchant Discount Rate*: the fee the card machine charges the merchant on each sale. It varies by payment method and installments. | `config/fees.ts`, `services/fees/` |
| **Installments** | Splitting a credit card purchase into several payments (2x, 3x... 12x). For the merchant, the more installments, the higher the fee. | `Charge.installments` |
| **Receivable** | An amount the merchant will receive in the future, for example each installment of a credit sale (D+30, D+60...). It can be anticipated for a fee. *Prepared for phase 2.* | `docs/ARCHITECTURE.md` |
| **Settlement** | The moment the money from a sale actually lands in the merchant's account. In the demo it's immediate (D+0). | `CHARGE_SETTLEMENT` |
| **Reversal** | Undoing a movement by creating another one, with the same amount and opposite direction. The original is never deleted. | `REVERSAL`, `LedgerService.reverse` |
| **Refund** | Returning the amount of a paid charge to the buyer. In the demo: reverses the fee and then the gross amount. | `ChargeService.refund` |
| **Idempotency** | Repeating the same request doesn't repeat the effect. A Pix sent twice with the same `Idempotency-Key` goes out only once. [Reference](https://docs.stripe.com/api/idempotent_requests) | `Idempotency-Key` header, `LedgerService.findIdempotent` |
| **Ledger** | The cash book: the list of all movements. It's like a bank statement: only new lines are written, nothing is ever deleted. | `transactions` table, `LedgerService` |
| **Cents** | Every amount is stored as an integer number of cents (R$ 12,34 = 1234). Avoids rounding errors from decimal numbers. | `Money`, `*Cents` fields |
| **Gross / net amount** | Gross = how much the buyer paid. Net = what's left for the merchant after the fee (gross − fee). | `Charge.amountCents`, `netAmountCents` |
| **PF / PJ** | Individual (CPF) and legal entity (company, CNPJ). | `Customer.type` |
| **i18n / locale** | "Internationalization": preparing the screens for more than one language. *Locale* is the chosen language (`pt-BR` or `en`), which also defines the money and date format. | `src/i18n/`, `mp_locale` cookie, `useI18n()` |
| **Entry kind** | What each income or expense was: salary, rent, sale, sale fee... It's a code (e.g., `RENT`), and the screen shows the name in the chosen language. | `INCOME_KINDS`, `EXPENSE_KINDS`, `Transaction.kind` |
