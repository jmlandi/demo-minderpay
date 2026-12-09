/**
 * What it is: the demo's FICTIONAL fee (MDR) table, by payment method and installments.
 * Why it exists: the merchant pays a fee on each sale and receives the net amount.
 *   The fees live here, separate from the code, so they are easy to read and adjust.
 * Used by: the strategies in services/fees/.
 *
 * Unit: basis points. 1 basis point = 0.01%. E.g.: 315 = 3.15%.
 * Using integers avoids rounding errors from decimal numbers.
 */

/** Divisor to turn basis points into a fraction: 315 / 10_000 = 0.0315. */
export const BASIS_POINTS_PER_UNIT = 10_000;

/** Pix: no fee (like several card machines on the market). */
export const PIX_FEE_BPS = 0;

/** Debit: single fee. */
export const DEBIT_FEE_BPS = 137;

/** Credit: the fee grows with the number of installments (index 0 = 1x, index 11 = 12x). */
export const CREDIT_FEE_BPS_BY_INSTALLMENTS = [315, 539, 612, 685, 757, 828, 899, 969, 1038, 1106, 1174, 1240];

/** Payment link: same table as credit + an extra for the convenience of selling remotely. */
export const PAYMENT_LINK_SURCHARGE_BPS = 100;
