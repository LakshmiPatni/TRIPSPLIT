import type { TravelPreference, WorkspaceMember } from './types';

export const CURRENCY_OPTIONS = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'JPY', 'AUD', 'THB'] as const;

export type ExploreCategory =
  | 'All'
  | 'Mountains'
  | 'Beaches'
  | 'Adventure'
  | 'Culture'
  | 'Food'
  | 'Weekend Getaways';

export interface ExploreDestinationItem {
  id: string;
  city: string;
  region: string;
  country: string;
  category: Exclude<ExploreCategory, 'All'>;
  tagline: string;
  description: string;
  bestFor: TravelPreference[];
  imageUrl: string;
  highlights: string[];
}

export const HERO_AUTH_PHOTO =
  'https://images.unsplash.com/photo-1524492412937-b28074a5d7da?auto=format&fit=crop&w=1400&q=80';

const CITY_PHOTO_MAP: Record<string, string> = {
  jaipur:
    'https://images.unsplash.com/photo-1599661046289-e31897846e41?auto=format&fit=crop&w=1200&q=80',
  udaipur:
    'https://images.unsplash.com/photo-1615836245337-f5b9b2303f10?auto=format&fit=crop&w=1200&q=80',
  pushkar:
    'https://images.unsplash.com/photo-1590050752117-238cb0fb12b1?auto=format&fit=crop&w=1200&q=80',
  ajmer:
    'https://images.unsplash.com/photo-1587474260584-136574528ed5?auto=format&fit=crop&w=1200&q=80',
  delhi:
    'https://images.unsplash.com/photo-1587474260584-136574528ed5?auto=format&fit=crop&w=1200&q=80',
  manali:
    'https://images.unsplash.com/photo-1626621341517-bbf3d9990a23?auto=format&fit=crop&w=1200&q=80',
  spiti:
    'https://images.unsplash.com/photo-1605649487212-47bdab064df7?auto=format&fit=crop&w=1200&q=80',
  kaza:
    'https://images.unsplash.com/photo-1605649487212-47bdab064df7?auto=format&fit=crop&w=1200&q=80',
  goa:
    'https://images.unsplash.com/photo-1512343879784-a960bf40e7f2?auto=format&fit=crop&w=1200&q=80',
  rishikesh:
    'https://images.unsplash.com/photo-1596040033229-a9821ebd058d?auto=format&fit=crop&w=1200&q=80',
  ladakh:
    'https://images.unsplash.com/photo-1581793745862-99fde7fa73d2?auto=format&fit=crop&w=1200&q=80',
  munnar:
    'https://images.unsplash.com/photo-1602216056096-3b40cc0c9944?auto=format&fit=crop&w=1200&q=80',
  kerala:
    'https://images.unsplash.com/photo-1602216056096-3b40cc0c9944?auto=format&fit=crop&w=1200&q=80',
  hampi:
    'https://images.unsplash.com/photo-1600100397608-f010e423b971?auto=format&fit=crop&w=1200&q=80',
  ayodhya:
    'https://images.unsplash.com/photo-1596040033229-a9821ebd058d?auto=format&fit=crop&w=1200&q=80',
  varanasi:
    'https://images.unsplash.com/photo-1596040033229-a9821ebd058d?auto=format&fit=crop&w=1200&q=80',
  prayagraj:
    'https://images.unsplash.com/photo-1590050752117-238cb0fb12b1?auto=format&fit=crop&w=1200&q=80',
  lucknow:
    'https://images.unsplash.com/photo-1524492412937-b28074a5d7da?auto=format&fit=crop&w=1200&q=80',
  agra:
    'https://images.unsplash.com/photo-1524492412937-b28074a5d7da?auto=format&fit=crop&w=1200&q=80',
  mumbai:
    'https://images.unsplash.com/photo-1582510003544-4d00b7f74220?auto=format&fit=crop&w=1200&q=80',
  pune:
    'https://images.unsplash.com/photo-1600100397608-f010e423b971?auto=format&fit=crop&w=1200&q=80',
  shimla:
    'https://images.unsplash.com/photo-1626621341517-bbf3d9990a23?auto=format&fit=crop&w=1200&q=80',
  jodhpur:
    'https://images.unsplash.com/photo-1577717903315-1691ae25ab3f?auto=format&fit=crop&w=1200&q=80',
  pondicherry:
    'https://images.unsplash.com/photo-1582510003544-4d00b7f74220?auto=format&fit=crop&w=1200&q=80',
};

const FALLBACK_DESTINATION_PHOTOS = [
  'https://images.unsplash.com/photo-1469854523086-cc02fe5d8800?auto=format&fit=crop&w=1200&q=80',
  'https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?auto=format&fit=crop&w=1200&q=80',
  'https://images.unsplash.com/photo-1501785888041-af3ef285b470?auto=format&fit=crop&w=1200&q=80',
];

export function getDestinationPhoto(name: string, coverUrl?: string | null): string {
  if (coverUrl && coverUrl.trim()) return coverUrl;
  const lower = name.toLowerCase();
  for (const [key, url] of Object.entries(CITY_PHOTO_MAP)) {
    if (lower.includes(key)) return url;
  }
  const idx = lower.length % FALLBACK_DESTINATION_PHOTOS.length;
  return FALLBACK_DESTINATION_PHOTOS[idx];
}

export const EXPLORE_DESTINATIONS: ExploreDestinationItem[] = [
  {
    id: 'dest-jaipur',
    city: 'Jaipur',
    region: 'Rajasthan',
    country: 'India',
    category: 'Culture',
    tagline: 'Pink-walled forts, rooftop chai & bustling craft bazaars',
    description:
      'Catch sunrise from Nahargarh Fort, wander Hawa Mahal & Johari Bazaar, and share a courtyard Rajasthani thali with the whole group.',
    bestFor: ['historical', 'shopping', 'food'],
    imageUrl: CITY_PHOTO_MAP.jaipur,
    highlights: ['Amer Fort', 'Hawa Mahal', 'Johari Bazaar', 'Chokhi Dhani'],
  },
  {
    id: 'dest-udaipur',
    city: 'Udaipur',
    region: 'Rajasthan',
    country: 'India',
    category: 'Culture',
    tagline: 'Misty lakes, golden-hour boat rides & hillside palaces',
    description:
      'Glide across Lake Pichola at sunset, explore City Palace courtyards, and unwind at lakeside cafes in the old quarter.',
    bestFor: ['historical', 'relaxation', 'food'],
    imageUrl: CITY_PHOTO_MAP.udaipur,
    highlights: ['Lake Pichola', 'City Palace', 'Ambrai Ghat', 'Monsoon Palace'],
  },
  {
    id: 'dest-manali',
    city: 'Manali',
    region: 'Himachal Pradesh',
    country: 'India',
    category: 'Mountains',
    tagline: 'Cedar valleys, riverside cafes & snow-capped passes',
    description:
      'Base yourselves in cozy wooden cottages in Old Manali, trek to Jogini Waterfall, and drive up toward Atal Tunnel and Solang Valley.',
    bestFor: ['mountains' as never, 'adventure', 'nature', 'relaxation'].filter(
      (x): x is TravelPreference => x !== ('mountains' as never),
    ),
    imageUrl: CITY_PHOTO_MAP.manali,
    highlights: ['Old Manali Cafes', 'Solang Valley', 'Jogini Falls', 'Sissu'],
  },
  {
    id: 'dest-goa',
    city: 'Goa',
    region: 'Konkan Coast',
    country: 'India',
    category: 'Beaches',
    tagline: 'Palm-fringed coves, Portuguese lanes & sunset beach shacks',
    description:
      'Split scooters along palm roads from Assagao cafes to quieter South Goa beaches like Palolem and Agonda.',
    bestFor: ['relaxation', 'food', 'nightlife'],
    imageUrl: CITY_PHOTO_MAP.goa,
    highlights: ['Fontainhas Walk', 'Palolem Cove', 'Chapora Sunset', 'Spice Farms'],
  },
  {
    id: 'dest-rishikesh',
    city: 'Rishikesh',
    region: 'Uttarakhand',
    country: 'India',
    category: 'Adventure',
    tagline: 'White-water rapids, Himalayan trails & riverside evening aarti',
    description:
      'Spend mornings rafting Ganga rapids or bungee jumping, and evenings watching Triveni Ghat lights with ginger-lemon tea.',
    bestFor: ['adventure', 'nature', 'budget_friendly'],
    imageUrl: CITY_PHOTO_MAP.rishikesh,
    highlights: ['White-Water Rafting', 'Laxman Jhula', 'Neer Garh Waterfall', 'Ganga Aarti'],
  },
  {
    id: 'dest-pushkar',
    city: 'Pushkar',
    region: 'Rajasthan',
    country: 'India',
    category: 'Weekend Getaways',
    tagline: 'Sacred lake ghats, sunset ropeways & rose-petal markets',
    description:
      'Perfect 1–2 day stop between Jaipur and Udaipur with rooftop hummus bowls, camel safaris, and Savitri Temple views.',
    bestFor: ['relaxation', 'shopping', 'budget_friendly'],
    imageUrl: CITY_PHOTO_MAP.pushkar,
    highlights: ['Pushkar Lake Ghats', 'Savitri Hills', 'Rose Markets', 'Sunset Point'],
  },
  {
    id: 'dest-kerala',
    city: 'Munnar & Alleppey',
    region: 'Kerala',
    country: 'India',
    category: 'Mountains',
    tagline: 'Emerald tea hills, spice breezes & overnight houseboats',
    description:
      'Pair misty tea plantation drives in Munnar with a peaceful shared houseboat glide through the backwaters.',
    bestFor: ['nature', 'relaxation', 'food'],
    imageUrl: CITY_PHOTO_MAP.kerala,
    highlights: ['Tea Estates', 'Eravikulam Park', 'Backwater Cruise', 'Fort Kochi'],
  },
  {
    id: 'dest-jodhpur',
    city: 'Jodhpur',
    region: 'Rajasthan',
    country: 'India',
    category: 'Food',
    tagline: 'Sky-blue lanes, Mehrangarh ziplining & saffron lassi',
    description:
      'Walk the blue old city to stepwells, soar over Chokelao gardens on the fort zipline, and feast on Mirchi Bada & Makhaniya Lassi.',
    bestFor: ['historical', 'food', 'adventure'],
    imageUrl: CITY_PHOTO_MAP.jodhpur,
    highlights: ['Mehrangarh Fort', 'Toorji Ka Jhalra', 'Clock Tower Spice Walk'],
  },
];

export const DESTINATION_CATEGORIES: ExploreCategory[] = [
  'All',
  'Mountains',
  'Beaches',
  'Adventure',
  'Culture',
  'Food',
  'Weekend Getaways',
];

export function describeMemberStatusSentence(
  member: WorkspaceMember,
  viewerUserId: string,
): string {
  const isMe = member.userId === viewerUserId;
  if (member.owedToOthersMinor === 0 && member.owedByOthersMinor === 0) {
    return isMe ? 'You are all settled.' : `${member.displayName} has already settled.`;
  }
  if (member.netMinor < 0) {
    return isMe
      ? `Overall, you owe ${member.owedToOthersFormatted}.`
      : `${member.displayName} owes ${member.owedToOthersFormatted}.`;
  }
  return isMe
    ? `Others owe you ${member.owedByOthersFormatted}.`
    : `Others owe ${member.displayName} ${member.owedByOthersFormatted}.`;
}

export function formatLoggedDateTime(iso: string, tripStartDate?: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  const datePart = dt.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const timePart = dt.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });
  if (tripStartDate) {
    const startMs = new Date(`${tripStartDate}T00:00:00`).getTime();
    const entryDayMs = new Date(
      dt.toLocaleDateString('en-CA') + 'T00:00:00',
    ).getTime();
    if (!Number.isNaN(startMs) && !Number.isNaN(entryDayMs)) {
      const dayNum = Math.floor((entryDayMs - startMs) / 86_400_000) + 1;
      if (dayNum >= 1 && dayNum <= 60) {
        return `Day ${dayNum} · ${datePart}, ${timePart}`;
      }
    }
  }
  return `${datePart}, ${timePart}`;
}

export function toDatetimeLocal(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatDurationMinutes(
  minutes: number | null,
  zeroLabel = '0m',
): string {
  if (!minutes || minutes <= 0) return zeroLabel;
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (mins > 0) parts.push(`${mins}m`);
  return parts.join(' ');
}
