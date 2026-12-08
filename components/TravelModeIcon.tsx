'use client';

import { Bike, Bus, Car, Footprints, MapPin, Plane, Train } from 'lucide-react';
import type { TravelMode } from '../src/domain/types';

export default function TravelModeIcon({
  mode,
  size = 15,
}: {
  mode: TravelMode | 'stop' | 'trip_start' | 'trip_end' | null;
  size?: number;
}) {
  switch (mode) {
    case 'bus':
      return <Bus size={size} color="var(--primary)" />;
    case 'train':
      return <Train size={size} color="#4338ca" />;
    case 'flight':
      return <Plane size={size} color="#0284c7" />;
    case 'bike/two-wheeler':
      return <Bike size={size} color="#059669" />;
    case 'walking':
      return <Footprints size={size} color="#64748b" />;
    case 'stop':
    case 'trip_start':
    case 'trip_end':
      return <MapPin size={size} color="var(--accent)" />;
    case 'car/cab':
    default:
      return <Car size={size} color="var(--primary)" />;
  }
}
