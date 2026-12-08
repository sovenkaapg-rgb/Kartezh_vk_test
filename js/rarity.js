export const RARITY = {
  common:    { key: 'common',    label: 'ОБЫЧНАЯ',     css: 'rarity-common',    burn: 10  },
  rare:      { key: 'rare',      label: 'РЕДКАЯ',      css: 'rarity-rare',      burn: 25  },
  winter:    { key: 'winter',    label: 'ЗИМНЯЯ',      css: 'rarity-winter',    burn: 60  },
  legendary: { key: 'legendary', label: 'ЛЕГЕНДАРНАЯ', css: 'rarity-legendary', burn: 100 },
};

export function resolveRarity(rarity) {
  const r = (rarity || '').toLowerCase().trim();
  if (r.startsWith('зим') || r.startsWith('winter') || r === 'frost' || r === 'ice') return RARITY.winter;
  if (r.startsWith('лега') || r === 'legendary') return RARITY.legendary;
  if (r.startsWith('ред')  || r === 'rare')      return RARITY.rare;
  return RARITY.common;
}

export function rarityClassOf(rarity) { return resolveRarity(rarity).key; }
export function rarityCss(rarity)      { return resolveRarity(rarity).css; }
export function rarityLabel(rarity)    { return resolveRarity(rarity).label; }
export function burnValue(rarity)      { return resolveRarity(rarity).burn; }