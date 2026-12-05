export interface LiveSite {url:string;name:string;timezone:string;currency:string}
export interface LiveRange {from:string;to:string}
export interface LiveDateRange extends LiveRange {timezone:string;basis:'order_created'}
export interface Coverage {complete:boolean;orders_total:number;orders_processed:number;limit:number;orders_in_other_currencies:number}
export interface LiveSummary {
  schema_version:1;source:'woocommerce';date_range:LiveDateRange;refreshed_at:string;currency:string;
  coverage:Coverage;
  metrics:{orders_total:number;paid_orders_count:number|null;paid_order_value_including_tax_shipping:string|null;refunds_on_period_orders:string|null;paid_order_value_after_refunds:string|null};
  status_counts:{status:string;label:string;count:number}[];
  definitions:Record<string,string>;
}
export interface Pagination {page:number;page_size:number;total:number;total_pages:number}
export interface LiveOrder {id:number;number:string;status:string;created_at:string|null;paid_at:string|null;currency:string;total:string;refund_total:string;payment_method_title:string;item_count:number}
export interface LiveOrders {schema_version:1;source:'woocommerce';refreshed_at:string;date_range:LiveDateRange;currency:string;orders:LiveOrder[];pagination:Pagination}
export interface LiveProduct {id:number;name:string;sku:string;type:string;status:string;price:string;stock_status:string;stock_quantity:number|null;permalink:string}
export interface LiveProducts {schema_version:1;source:'woocommerce';refreshed_at:string;currency:string;products:LiveProduct[];pagination:Pagination}
export type LiveErrorCode='invalid_state'|'expired_state'|'denied'|'invalid_callback'|'storage_unavailable'|'crypto_unavailable'|'invalid_response'|'network'|'unauthorized'|'forbidden'|'rate_limited'|'service_unavailable'|'bad_request'|'aborted'|'session_changed';
export class LiveError extends Error {constructor(public readonly code:LiveErrorCode){super(code);this.name='LiveError'}}
export type ConnectionStatus='disconnected'|'authorizing'|'connected'|'expired'|'error'|'denied';
export interface ConnectionSnapshot {status:ConnectionStatus;site:LiveSite|null;expiresAt:number|null;error:LiveErrorCode|null}
