export interface LocationCoordinates {
  latitude: number;
  longitude: number;
}

export type LocationErrorCode =
  | 'PERMISSION_DENIED'
  | 'PERMISSION_BLOCKED'
  | 'GPS_DISABLED'
  | 'TIMEOUT'
  | 'POOR_ACCURACY'
  | 'POSITION_UNAVAILABLE'
  | 'INVALID_COORDINATES';

export interface UserLocation {
  formattedAddress: string;
  shortAddress: string;
  locality?: string;
  subLocality?: string;
  street?: string;
  houseNumber?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
  countryCode?: string;
  coordinates?: LocationCoordinates;
  accuracyMeters?: number;
  isApproximate?: boolean;
  geocodeFailed?: boolean;
  timestamp?: number;
  isLiveGps: boolean;
  isLoading: boolean;
  error?: string | null;
  errorCode?: LocationErrorCode | null;
}

export interface GpsFetchResult {
  ok: boolean;
  location?: UserLocation;
  errorCode?: LocationErrorCode;
  errorMessage?: string;
}
