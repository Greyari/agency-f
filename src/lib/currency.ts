/** The API's Invoice::CURRENCIES: one list for job orders, clients and invoices. */
export const CURRENCIES = ['USD', 'SGD', 'IDR'] as const
export type Currency = (typeof CURRENCIES)[number]
