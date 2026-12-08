const CITY_COORDS: Record<string, { lat: number; lng: number }> = {
  delhi: { lat: 28.6139, lng: 77.209 },
  newdelhi: { lat: 28.6139, lng: 77.209 },
  jaipur: { lat: 26.9124, lng: 75.7873 },
  ajmer: { lat: 26.4499, lng: 74.6399 },
  pushkar: { lat: 26.4897, lng: 74.5511 },
  udaipur: { lat: 24.5854, lng: 73.7125 },
  jodhpur: { lat: 26.2389, lng: 73.0243 },
  jaisalmer: { lat: 26.9157, lng: 70.9083 },
  bikaner: { lat: 28.0229, lng: 73.3119 },
  mountabu: { lat: 24.5926, lng: 72.7156 },
  chittorgarh: { lat: 24.8887, lng: 74.6269 },
  bundi: { lat: 25.4305, lng: 75.6499 },
  kota: { lat: 25.2138, lng: 75.8648 },
  ranthambore: { lat: 26.0173, lng: 76.5026 },
  kumbhalgarh: { lat: 25.1489, lng: 73.582 },
  agra: { lat: 27.1767, lng: 78.0081 },
  mathura: { lat: 27.4924, lng: 77.6737 },
  vrindavan: { lat: 27.565, lng: 77.6593 },
  varanasi: { lat: 25.3176, lng: 82.9739 },
  kashi: { lat: 25.3176, lng: 82.9739 },
  banaras: { lat: 25.3176, lng: 82.9739 },
  ayodhya: { lat: 26.7922, lng: 82.1998 },
  lucknow: { lat: 26.8467, lng: 80.9462 },
  prayagraj: { lat: 25.4358, lng: 81.8463 },
  allahabad: { lat: 25.4358, lng: 81.8463 },
  kanpur: { lat: 26.4499, lng: 80.3319 },
  rishikesh: { lat: 30.0869, lng: 78.2676 },
  haridwar: { lat: 29.9457, lng: 78.1642 },
  dehradun: { lat: 30.3165, lng: 78.0322 },
  mussoorie: { lat: 30.4598, lng: 78.0644 },
  nainital: { lat: 29.3919, lng: 79.4542 },
  jimcorbett: { lat: 29.53, lng: 78.7747 },
  auli: { lat: 30.5285, lng: 79.567 },
  kedarnath: { lat: 30.7346, lng: 79.0669 },
  badrinath: { lat: 30.7433, lng: 79.4938 },
  shimla: { lat: 31.1048, lng: 77.1734 },
  manali: { lat: 32.2432, lng: 77.1892 },
  kasol: { lat: 32.01, lng: 77.315 },
  dharamshala: { lat: 32.219, lng: 76.3234 },
  mcleodganj: { lat: 32.2426, lng: 76.3213 },
  dalhousie: { lat: 32.5387, lng: 75.971 },
  chandigarh: { lat: 30.7333, lng: 76.7794 },
  amritsar: { lat: 31.634, lng: 74.8723 },
  srinagar: { lat: 34.0837, lng: 74.7973 },
  gulmarg: { lat: 34.0484, lng: 74.3805 },
  pahalgam: { lat: 34.0161, lng: 75.315 },
  leh: { lat: 34.1526, lng: 77.5771 },
  spiti: { lat: 32.2461, lng: 78.0349 },
  kaza: { lat: 32.2276, lng: 78.0715 },
  mumbai: { lat: 19.076, lng: 72.8777 },
  pune: { lat: 18.5204, lng: 73.8567 },
  lonavala: { lat: 18.7557, lng: 73.4091 },
  mahabaleshwar: { lat: 17.9307, lng: 73.6477 },
  alibaug: { lat: 18.6414, lng: 72.8722 },
  nashik: { lat: 19.9975, lng: 73.7898 },
  shirdi: { lat: 19.7645, lng: 74.4762 },
  aurangabad: { lat: 19.8762, lng: 75.3433 },
  nagpur: { lat: 21.1458, lng: 79.0882 },
  goa: { lat: 15.2993, lng: 74.124 },
  panaji: { lat: 15.4909, lng: 73.8278 },
  gokarna: { lat: 14.5479, lng: 74.3188 },
  hampi: { lat: 15.335, lng: 76.46 },
  bengaluru: { lat: 12.9716, lng: 77.5946 },
  bangalore: { lat: 12.9716, lng: 77.5946 },
  mysuru: { lat: 12.2958, lng: 76.6394 },
  mysore: { lat: 12.2958, lng: 76.6394 },
  coorg: { lat: 12.3375, lng: 75.8069 },
  chikmagalur: { lat: 13.3161, lng: 75.772 },
  mangalore: { lat: 12.9141, lng: 74.856 },
  ooty: { lat: 11.4102, lng: 76.695 },
  kodaikanal: { lat: 10.2381, lng: 77.4892 },
  kochi: { lat: 9.9312, lng: 76.2673 },
  munnar: { lat: 10.0889, lng: 77.0595 },
  alleppey: { lat: 9.4981, lng: 76.3388 },
  varkala: { lat: 8.7379, lng: 76.7163 },
  trivandrum: { lat: 8.5241, lng: 76.9366 },
  chennai: { lat: 13.0827, lng: 80.2707 },
  pondicherry: { lat: 11.9416, lng: 79.8083 },
  puducherry: { lat: 11.9416, lng: 79.8083 },
  madurai: { lat: 9.9252, lng: 78.1198 },
  rameswaram: { lat: 9.2876, lng: 79.3129 },
  kanyakumari: { lat: 8.0883, lng: 77.5385 },
  tirupati: { lat: 13.6288, lng: 79.4192 },
  hyderabad: { lat: 17.385, lng: 78.4867 },
  vijayawada: { lat: 16.5062, lng: 80.648 },
  visakhapatnam: { lat: 17.6868, lng: 83.2185 },
  vizag: { lat: 17.6868, lng: 83.2185 },
  bhubaneswar: { lat: 20.2961, lng: 85.8245 },
  puri: { lat: 19.8135, lng: 85.8312 },
  kolkata: { lat: 22.5726, lng: 88.3639 },
  darjeeling: { lat: 27.041, lng: 88.2663 },
  gangtok: { lat: 27.3314, lng: 88.6138 },
  shillong: { lat: 25.5788, lng: 91.8933 },
  cherrapunji: { lat: 25.2702, lng: 91.7323 },
  guwahati: { lat: 26.1445, lng: 91.7362 },
  kaziranga: { lat: 26.5775, lng: 93.1711 },
  patna: { lat: 25.5941, lng: 85.1376 },
  bodhgaya: { lat: 24.6961, lng: 84.987 },
  ranchi: { lat: 23.3441, lng: 85.3096 },
  indore: { lat: 22.7196, lng: 75.8577 },
  bhopal: { lat: 23.2599, lng: 77.4126 },
  ujjain: { lat: 23.1765, lng: 75.7885 },
  khajuraho: { lat: 24.8318, lng: 79.9199 },
  ahmedabad: { lat: 23.0225, lng: 72.5714 },
  surat: { lat: 21.1702, lng: 72.8311 },
  vadodara: { lat: 22.3072, lng: 73.1812 },
  rajkot: { lat: 22.3039, lng: 70.8022 },
  dwarka: { lat: 22.2442, lng: 68.9685 },
  somnath: { lat: 20.888, lng: 70.4012 },
  diu: { lat: 20.7144, lng: 70.9874 },
  portblair: { lat: 11.6234, lng: 92.7265 },
  dubai: { lat: 25.2048, lng: 55.2708 },
  abudhabi: { lat: 24.4539, lng: 54.3773 },
  bangkok: { lat: 13.7563, lng: 100.5018 },
  phuket: { lat: 7.8804, lng: 98.3923 },
  singapore: { lat: 1.3521, lng: 103.8198 },
  bali: { lat: -8.3405, lng: 115.092 },
  kathmandu: { lat: 27.7172, lng: 85.324 },
  pokhara: { lat: 28.2096, lng: 83.9856 },
  london: { lat: 51.5072, lng: -0.1276 },
  paris: { lat: 48.8566, lng: 2.3522 },
  tokyo: { lat: 35.6762, lng: 139.6503 },
};

export function lookupKnownCityCoords(
  name: string,
): { latitude: number; longitude: number } | null {
  const primaryToken = name.split(',')[0]?.trim() || name;
  const candidates = [primaryToken, name].map((s) =>
    s.toLowerCase().replace(/[^a-z]/g, ''),
  );
  for (const norm of candidates) {
    if (!norm) continue;
    if (CITY_COORDS[norm]) {
      return { latitude: CITY_COORDS[norm].lat, longitude: CITY_COORDS[norm].lng };
    }
    for (const [key, coords] of Object.entries(CITY_COORDS)) {
      if (norm.includes(key)) {
        return { latitude: coords.lat, longitude: coords.lng };
      }
    }
  }
  return null;
}

export async function geocodeStopName(
  name: string,
): Promise<{ latitude: number; longitude: number } | null> {
  const known = lookupKnownCityCoords(name);
  if (known) return known;

  const primaryToken = name.split(',')[0]?.trim() || name;

  // Optional live OpenStreetMap Nominatim lookup with strict 2000ms timeout
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2000);
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(primaryToken)}`,
      {
        headers: { 'User-Agent': 'TripSplit/1.0' },
        signal: controller.signal,
      },
    );
    if (!res.ok) return null;
    const rows = (await res.json()) as { lat?: string; lon?: string }[];
    if (rows[0]?.lat && rows[0]?.lon) {
      const latitude = Number(rows[0].lat);
      const longitude = Number(rows[0].lon);
      if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
        return { latitude, longitude };
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
