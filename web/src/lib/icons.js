/* Icons for shop categories and featured collections, chosen from the NAME (no product photos).
   Edit the lists below to change an icon; the first rule that matches wins. New categories get an icon
   automatically from these rules, and anything unknown gets the fallback. */
import { LayoutGrid, Coins, Banknote, Globe, IndianRupee, Hash, Stamp, Medal, Crown, Gem, Layers, Landmark, History, Award, Tag } from 'lucide-react';

export const ALL_ICON = LayoutGrid;
export const FALLBACK_ICON = Tag;

/** [pattern on the lower-case category name, icon] – order matters. */
export const CATEGORY_ICONS = [
  [/foreign|world|international|overseas/, Globe],
  [/coin|paisa|anna|mohur|mint/, Coins],
  [/fancy|serial|786|holy|number/, Hash],
  [/british.*(note|currency)/, Banknote],
  [/(^|\s)(india|indian|republic)\b.*(note|currency)/, IndianRupee],
  [/note|bank|currency|paper money/, Banknote],
  [/stamp|postal|cover/, Stamp],
  [/medal|token|badge/, Medal],
  [/british|king|queen|royal|princely|mughal/, Crown],
  [/silver|gold|proof|unc|gem/, Gem],
  [/set|lot|bundle|album|collection/, Layers],
  [/ancient|antique|histor|heritage/, Landmark]
];

export function categoryIcon(name) {
  const n = String(name || '').toLowerCase().trim();
  if (!n || n === 'all') return ALL_ICON;
  const hit = CATEGORY_ICONS.find(([re]) => re.test(n));
  return hit ? hit[1] : FALLBACK_ICON;
}

/** Featured collections by their key (lib/catalog COLLECTIONS). */
export const COLLECTION_ICONS = {
  british: Crown,   // British India
  fancy: Hash,      // Fancy numbers
  coins: Gem,       // Rare coins
  notes: History,   // Historical banknotes
  foreign: Globe,   // Foreign currency
  proof: Award      // Proof & UNC sets
};
export const collectionIcon = (key, name) => COLLECTION_ICONS[key] || categoryIcon(name);
