import React from 'react';
import {CreditCard} from 'lucide-react';

export const cards = ['Tarjeta de crédito','Tarjeta de débito'];

export default function CardMethods({value,onChange,disabled=false}) {
  return cards.map(method=><button type="button" key={method} disabled={disabled}
    aria-pressed={value===method} onClick={()=>onChange(method)}
    className={'p-3 rounded-xl border font-bold text-xs flex items-center justify-center gap-2 disabled:opacity-60 '+(value===method?'bg-lime-50 border-lime-700 text-lime-800':'bg-white border-slate-200 text-slate-700')}>
    <CreditCard size={18}/>{method}
  </button>);
}
