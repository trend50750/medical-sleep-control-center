import type { ReactNode } from 'react';
export type PageId='overview'|'ads'|'social'|'orders'|'products'|'customers'|'finance'|'creative'|'website'|'assistant'|'automations'|'integrations'|'reports'|'settings';
export interface PeriodRange {id:string;label:string;days:number;from:string;to:string}
export interface PageProps {period:PeriodRange;search:string;notify:(message:string)=>void;navigate:(page:PageId)=>void}
export type Tone='green'|'blue'|'orange'|'red'|'purple'|'gray'|'teal';
export interface Product {id:string;name:string;category:string;variant:string;price:number;cost:number;stock:number;image:string}
export interface Order {id:string;customer:string;city:string;productId:string;quantity:number;total:number;date:string;status:string;payment:string;shipping:string;channel:string;refund:number}
export interface Campaign {id:string;name:string;platform:string;objective:string;status:string;product:string;budget:number;daily:{date:string;spend:number;revenue:number;results:number;clicks:number;impressions:number}[]}
export type Children=ReactNode;
