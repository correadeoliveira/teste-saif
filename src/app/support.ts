import { Cross, Pill, Shield, ShoppingCart } from "lucide-react";

export type Place = { name: string; lat: number; lng: number };
export type SupportPoint = Place & { type: string; id?: string; address?: string | null };
export type PointGroup = { center: { lat: number; lng: number }; points: SupportPoint[] };

export const categories = [
  { name: "Delegacias", label: "Delegacia", icon: Shield, types: ["delegacia", "del"] },
  { name: "Urgências", label: "Urgência", icon: Cross, types: ["urgencia", "hospital", "hosp"] },
  { name: "Farmácias", label: "Farmácia", icon: Pill, types: ["farmacia", "farm"] },
  { name: "Mercados", label: "Mercado", icon: ShoppingCart, types: ["mercado", "merc"] },
];

export const displayDate = (value?: string) => value?.slice(0, 10).split("-").reverse().join("/") || "—";
const distanceFormat = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
export const distanceLabel = (m: number) => m < 1000 ? Math.round(m) + " m" : distanceFormat.format(m / 1000) + " km";

// GeoSampa mistura nomes em caixa alta com siglas de serviços.
export function displayName(value: string) {
  if (value !== value.toUpperCase()) return value;
  return value.toLowerCase().replace(/\p{L}+/gu, word => {
    if (/^(da|das|de|do|dos|e)$/.test(word)) return word;
    if (/^(ama|upa|ubs|dp|ps|psm|ii|iii|iv|samu)$/.test(word)) return word.toUpperCase();
    return word[0].toUpperCase() + word.slice(1);
  });
}
