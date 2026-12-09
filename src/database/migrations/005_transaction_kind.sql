-- Migration 005: income/expense kind of each entry (SALARY, RENT, SALE...).
-- The screens show the kind's name in the chosen language; `description` keeps only the free-text detail.
-- The column accepts NULL because the ledger is immutable (old rows can't be filled in with UPDATE):
-- in those cases the app uses the `type` default kind (e.g., PIX_OUT → PIX_SENT).
ALTER TABLE transactions ADD COLUMN kind TEXT CHECK (kind IS NULL OR kind IN (
  'SALARY', 'PIX_RECEIVED', 'SALE', 'DEPOSIT', 'CAPITAL_CONTRIBUTION', 'BILL_SPLIT', 'FEE_REFUND',
  'PIX_SENT', 'CARD_PURCHASE', 'RENT', 'ELECTRICITY_BILL', 'INTERNET_BILL', 'SUPPLIER_PAYMENT', 'SALE_FEE',
  'CUSTOMER_REFUND', 'REVERSAL'
));
