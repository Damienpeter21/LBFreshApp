// src/modules/profile/utils/addressMapper.ts
import { API_SETTINGS } from '../../../app/config';
import { AddressType, SavedAddress } from '../types/address';
import { CustomerAddressPayload } from '../services/customerService';

const toValidGeoFloat = (val: unknown): number | undefined => {
  if (val === undefined || val === null || val === false || val === '') {
    return undefined;
  }
  const num = Number(val);
  if (!Number.isFinite(num) || num === 0 || Math.abs(num) > 180) {
    return undefined;
  }
  return Number(num.toFixed(7));
};

/**
 * Checks whether an Odoo partner record contains a genuine delivery street address.
 * Bare customer contact profiles (with no street/flat address) are not delivery addresses.
 */
export const isRealDeliveryAddress = (rawPartner: any): boolean => {
  if (!rawPartner) return false;
  const flatNo = String(rawPartner.street || '').trim();
  const streetArea = String(rawPartner.street2 || '').trim();
  return Boolean(flatNo || streetArea);
};

/**
 * Maps an Odoo `res.partner` record into a `SavedAddress` object.
 */
export const mapOdooPartnerToSavedAddress = (
  rawPartner: any,
  isDefault = false,
): SavedAddress => {
  if (!rawPartner) {
    return {
      id: '0',
      name: 'User',
      phone: '',
      pincode: '',
      flatNo: '',
      streetArea: '',
      city: '',
      state: '',
      type: 'HOME',
      isDefault: false,
    };
  }

  const id = String(rawPartner.id || rawPartner.address_id || rawPartner.partner_id || '');
  const name = String(rawPartner.name || rawPartner.contact_name || 'My Address');
  const phone = String(rawPartner.phone || rawPartner.mobile || '');
  const flatNo = String(rawPartner.street || rawPartner.house_no || rawPartner.flat_no || '').trim();
  const rawStreet2 = String(rawPartner.street2 || rawPartner.area || rawPartner.locality || '').trim();

  // Extract optional embedded landmark cleanly so edits don't duplicate "Landmark:"
  let streetArea = rawStreet2;
  let landmark = rawPartner.landmark ? String(rawPartner.landmark).trim() : undefined;
  const landmarkMatch = rawStreet2.match(/^(.*?)(?:,\s*)?Landmark:\s*(.+)$/i);
  if (landmarkMatch) {
    streetArea = (landmarkMatch[1] || '').trim();
    if (!landmark && landmarkMatch[2]) {
      landmark = landmarkMatch[2].trim();
    }
  }

  const city = String(rawPartner.city || '');
  const pincode = String(rawPartner.zip || rawPartner.pincode || rawPartner.postal_code || '');

  let state = '';
  let stateId: number | undefined;
  if (Array.isArray(rawPartner.state_id) && rawPartner.state_id.length > 0) {
    stateId = Number(rawPartner.state_id[0]) || undefined;
    state = String(rawPartner.state_id[1] || '');
  } else if (typeof rawPartner.state_id === 'number') {
    stateId = rawPartner.state_id;
  } else if (typeof rawPartner.state === 'string') {
    state = rawPartner.state;
  }

  let country = '';
  let countryId: number | undefined;
  if (Array.isArray(rawPartner.country_id) && rawPartner.country_id.length > 0) {
    countryId = Number(rawPartner.country_id[0]) || undefined;
    country = String(rawPartner.country_id[1] || '');
  } else if (typeof rawPartner.country_id === 'number') {
    countryId = rawPartner.country_id;
  } else if (typeof rawPartner.country === 'string') {
    country = rawPartner.country;
  }

  const isVerified = Boolean(
    rawPartner.is_verified ||
      rawPartner.verified ||
      rawPartner.is_deliverable ||
      rawPartner.delivery_verified ||
      rawPartner.state === 'verified',
  );

  const latitude =
    toValidGeoFloat(rawPartner.latitude) ?? toValidGeoFloat(rawPartner.partner_latitude);
  const longitude =
    toValidGeoFloat(rawPartner.longitude) ?? toValidGeoFloat(rawPartner.partner_longitude);

  let type: AddressType = 'HOME';
  const nameLower = name.toLowerCase();
  if (nameLower.includes('work') || nameLower.includes('office')) {
    type = 'WORK';
  } else if (rawPartner.type === 'other') {
    type = 'OTHER';
  }

  return {
    id,
    name,
    phone,
    pincode,
    flatNo,
    streetArea,
    landmark,
    city,
    state,
    stateId,
    country,
    countryId,
    type,
    isDefault: Boolean(isDefault || rawPartner.is_default),
    isVerified,
    latitude,
    longitude,
  };
};

/**
 * Converts a `SavedAddress` or partial address into a `CustomerAddressPayload` for Odoo API.
 * Sends native floats for both `latitude`/`longitude` and `partner_latitude`/`partner_longitude`.
 */
export const mapSavedAddressToOdooPayload = (
  addr: Partial<SavedAddress>,
): CustomerAddressPayload => {
  const lat = toValidGeoFloat(addr.latitude);
  const lon = toValidGeoFloat(addr.longitude);

  const area = (addr.streetArea || '').trim();
  const landmark = (addr.landmark || '').trim();
  const combinedStreet2 = area && landmark ? `${area}, Landmark: ${landmark}` : area || landmark || undefined;

  return {
    name: addr.name || 'Delivery Address',
    phone: addr.phone,
    mobile: addr.phone,
    street: (addr.flatNo || addr.streetArea || '').trim(),
    street2: combinedStreet2,
    city: (addr.city || API_SETTINGS.defaultCity).trim(),
    zip: (addr.pincode || API_SETTINGS.defaultPostalCode).trim(),
    type: 'delivery',
    latitude: lat,
    longitude: lon,
    partner_latitude: lat,
    partner_longitude: lon,
    stateId: addr.stateId,
    state_id: addr.stateId,
    countryId: addr.countryId,
    country_id: addr.countryId,
  };
};
