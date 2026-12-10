# Tracking plan

> Generated from `src/analytics/trackingPlan.ts` by `npm run tracking-plan`. Edit that file, not this one.

## Rules

- Events are written by hand in the app. No vendor autocapture, and no vendor script in the browser.
- Properties are ids, amounts (in cents) and closed lists. Never CPF, email, name, phone, a Pix key or typed text.
- An event with a missing, unknown or invalid property is dropped and logged as `analytics_rejected`.
- Page views and clicks send a screen name and an element id, never the URL or the button text.
- Nothing is sent while `DRY_RUN=true` (the default) or while a provider has no key.

## Which provider gets what

| Category | amplitude | braze | airbridge |
| --- | :---: | :---: | :---: |
| screen | ✓ | — | — |
| interaction | ✓ | — | — |
| account | ✓ | ✓ | ✓ |
| transfer | ✓ | ✓ | ✓ |
| transaction | ✓ | ✓ | ✓ |
| card | ✓ | ✓ | ✓ |
| agent | ✓ | ✓ | ✓ |

Amplitude shows `accountId` as the user id. Braze and AirBridge skip events that have no `accountId`.

## Events

A property marked `?` is optional.

### screen

| Event | When | Properties |
| --- | --- | --- |
| `page_viewed` | A screen was shown | `screen` (sign_in, home, statement, statement_chat, summary, pix_key, pix_amount, pix_confirm, pix_receipt, pix_keys, charges, cards, error)<br>`locale` (pt-BR, en)<br>`accountId?` (id) |

### interaction

| Event | When | Properties |
| --- | --- | --- |
| `element_clicked` | A tracked button or link was clicked | `elementId` (a click id)<br>`screen` (sign_in, home, statement, statement_chat, summary, pix_key, pix_amount, pix_confirm, pix_receipt, pix_keys, charges, cards, error)<br>`accountId?` (id) |

### account

| Event | When | Properties |
| --- | --- | --- |
| `signed_in` | A customer signed in | `accountId` (id) |
| `signed_out` | A customer signed out | `accountId` (id) |
| `language_changed` | The screen language was switched | `locale` (pt-BR, en)<br>`accountId?` (id) |
| `account_created` | An account was opened | `accountId` (id)<br>`customerType` (PF, PJ) |
| `account_status_changed` | An account was blocked, unblocked or closed | `accountId` (id)<br>`status` (ACTIVE, BLOCKED, CLOSED) |

### transfer

| Event | When | Properties |
| --- | --- | --- |
| `pix_sent` | A Pix transfer left the account | `accountId` (id)<br>`transactionId` (id)<br>`amountCents` (cents)<br>`isInternal` (true/false) |
| `pix_received` | A Pix transfer arrived from another account in this bank | `accountId` (id)<br>`amountCents` (cents) |
| `pix_failed` | A Pix transfer was refused | `accountId` (id)<br>`amountCents` (cents)<br>`reason` (code) |
| `pix_key_created` | A Pix key was registered | `accountId` (id)<br>`keyType` (CPF, CNPJ, EMAIL, PHONE, RANDOM) |
| `pix_key_deleted` | A Pix key was removed | `accountId` (id)<br>`keyType` (CPF, CNPJ, EMAIL, PHONE, RANDOM) |

### transaction

| Event | When | Properties |
| --- | --- | --- |
| `deposit_made` | Money was deposited | `accountId` (id)<br>`transactionId` (id)<br>`amountCents` (cents) |
| `transaction_reversed` | A transaction was reversed | `accountId` (id)<br>`transactionId` (id)<br>`amountCents` (cents) |
| `charge_created` | A merchant created a charge | `accountId` (id)<br>`chargeId` (id)<br>`method` (PIX, DEBIT, CREDIT, PAYMENT_LINK)<br>`installments` (number)<br>`amountCents` (cents) |
| `charge_paid` | A charge was paid | `accountId` (id)<br>`chargeId` (id)<br>`method` (PIX, DEBIT, CREDIT, PAYMENT_LINK)<br>`installments` (number)<br>`amountCents` (cents)<br>`feeCents` (cents) |
| `charge_canceled` | A pending charge was canceled | `accountId` (id)<br>`chargeId` (id)<br>`method` (PIX, DEBIT, CREDIT, PAYMENT_LINK)<br>`installments` (number)<br>`amountCents` (cents) |
| `charge_refunded` | A paid charge was refunded | `accountId` (id)<br>`chargeId` (id)<br>`method` (PIX, DEBIT, CREDIT, PAYMENT_LINK)<br>`installments` (number)<br>`amountCents` (cents) |
| `card_purchase_made` | A purchase was made with a card | `accountId` (id)<br>`cardId` (id)<br>`cardKind` (DEBIT, CREDIT)<br>`amountCents` (cents)<br>`installments` (number)<br>`category` (FOOD, TRANSPORT, HOUSING, LEISURE, HEALTH, SHOPPING, SERVICES, EDUCATION, TRANSFERS, INCOME, SALES, FEES, OTHER) |

### card

| Event | When | Properties |
| --- | --- | --- |
| `card_issued` | A card was issued | `accountId` (id)<br>`cardId` (id)<br>`cardKind` (DEBIT, CREDIT)<br>`isVirtual` (true/false) |
| `card_status_changed` | A card was blocked, unblocked or canceled | `accountId` (id)<br>`cardId` (id)<br>`status` (ACTIVE, BLOCKED, CANCELED) |
| `card_limit_changed` | A card's limit was changed | `accountId` (id)<br>`cardId` (id)<br>`limitCents` (cents) |

### agent

| Event | When | Properties |
| --- | --- | --- |
| `agent_summary_requested` | The balance summary was requested | `accountId` (id)<br>`period` (7d, 30d, month)<br>`source` (llm, mock)<br>`hasQuestion` (true/false) |
| `statement_agent_question_asked` | A question was asked in the statement chat | `accountId` (id)<br>`source` (llm, mock)<br>`turn` (number) |

## Screens

`sign_in`, `home`, `statement`, `statement_chat`, `summary`, `pix_key`, `pix_amount`, `pix_confirm`, `pix_receipt`, `pix_keys`, `charges`, `cards`, `error`

## Click ids

`nav_home`, `nav_statement`, `nav_pix`, `nav_charges`, `nav_cards`, `header_home`, `header_language`, `header_sign_out`, `sign_in_customer`, `home_balance_toggle`, `shortcut_pix`, `shortcut_charges`, `shortcut_cards`, `home_full_statement`, `home_agent_cta`, `statement_tab_list`, `statement_tab_chat`, `statement_filter_all`, `statement_filter_in`, `statement_filter_out`, `statement_load_more`, `chat_suggestion`, `chat_ask`, `chat_new_conversation`, `summary_back`, `summary_period`, `summary_ask`, `summary_see_charges`, `pix_tab_send`, `pix_tab_keys`, `pix_continue`, `pix_demo_recipient`, `pix_review`, `pix_change_key`, `pix_confirm`, `pix_change_amount`, `pix_back_home`, `pix_key_create`, `pix_key_edit`, `pix_key_save`, `pix_key_delete`, `charge_calculate`, `charge_create`, `charge_pay`, `charge_cancel`, `charge_refund`, `card_request`, `card_block`, `card_unblock`, `error_back_home`

## How to change it

| To do this | Do this |
| --- | --- |
| Add an event | Add it to `TRACKING_PLAN`, then call `analytics.track(...)` in the service that does the action, after the data is saved |
| Track a new button | Add an id to `CLICK_IDS`, then put it on the element (`track="..."` or `data-track="..."`) |
| Track a new screen | Add a name to `SCREENS` and its path to `src/analytics/screens.ts` |
| Change what a provider gets | Edit its line in `DESTINATION_ROUTES` |
| Add a provider | Write a class with a `track(event, properties)` method (copy `BrazeTracker.ts`), add its line to `DESTINATION_ROUTES`, and pass it to `GovernedTracker` in `analyticsWiring.ts` |

After any change: `npm run tracking-plan`, then `npm test`.
