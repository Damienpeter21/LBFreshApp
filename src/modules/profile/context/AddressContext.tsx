// src/modules/profile/context/AddressContext.tsx
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { storage } from '../../../storage/AsyncStorage';
import { useAuth } from '../../auth';
import { CustomerService } from '../services/customerService';
import { SavedAddress } from '../types/address';
import {
  isRealDeliveryAddress,
  mapOdooPartnerToSavedAddress,
  mapSavedAddressToOdooPayload,
} from '../utils/addressMapper';

const ADDRESS_STORAGE_KEY = '@lb_fresh_saved_addresses';
const DEFAULT_ADDRESS_ID_KEY = '@lb_fresh_default_address_id';

interface AddressContextType {
  addresses: SavedAddress[];
  selectedAddress: SavedAddress | null;
  loading: boolean;
  addAddress: (addr: Omit<SavedAddress, 'id'>) => Promise<SavedAddress>;
  updateAddress: (id: string, addr: Partial<SavedAddress>) => Promise<void>;
  deleteAddress: (id: string) => Promise<void>;
  setDefaultAddress: (id: string, addressOverride?: SavedAddress) => Promise<void>;
  selectAddress: (id: string) => void;
  selectAndVerifyAddress: (addressId: string, orderId?: number | string | null) => Promise<any>;
  refreshAddresses: (orderId?: number | string | null) => Promise<void>;
}

const AddressContext = createContext<AddressContextType | undefined>(undefined);

export const AddressProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isAuthenticated } = useAuth();
  const partnerId = user?.partnerId || (user as any)?.id;

  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const addressesRef = useRef<SavedAddress[]>([]);
  addressesRef.current = addresses;
  const [selectedAddressId, setSelectedAddressId] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);

  const fetchAddresses = useCallback(async (orderId?: number | string | null) => {
    if (!isAuthenticated || !partnerId) {
      setAddresses([]);
      addressesRef.current = [];
      setSelectedAddressId('');
      return;
    }

    setLoading(true);
    try {
      // Call custom Odoo delivery address list API (/api/delivery/address/list) with fallback
      const res = await CustomerService.fetchDeliveryAddressList(orderId, partnerId);
      const rawAddresses = Array.isArray(res?.result) ? res.result : [];

      // Filter to genuine delivery addresses
      const validAddresses = rawAddresses.filter(isRealDeliveryAddress);

      if (validAddresses.length > 0) {
        const storedDefaultId = await storage.getString(`${DEFAULT_ADDRESS_ID_KEY}_${partnerId}`);
        const initialMapped = validAddresses.map((p: any) =>
          mapOdooPartnerToSavedAddress(p, false),
        );

        const preferredDefault =
          (storedDefaultId && initialMapped.find((a: SavedAddress) => String(a.id) === String(storedDefaultId))) ||
          initialMapped.find((a: SavedAddress) => a.isDefault) ||
          initialMapped.find((_: SavedAddress, i: number) => validAddresses[i]?.type === 'delivery') ||
          initialMapped[0];

        const resolvedDefaultId = preferredDefault ? String(preferredDefault.id) : '';
        const mapped = initialMapped.map((a: SavedAddress) => ({
          ...a,
          isDefault: Boolean(resolvedDefaultId && String(a.id) === resolvedDefaultId),
        }));

        addressesRef.current = mapped;
        setAddresses(mapped);
        if (partnerId) {
          storage.setJson(`${ADDRESS_STORAGE_KEY}_${partnerId}`, mapped);
        }

        // Keep currently selected address if it still exists, else fallback to default or first
        setSelectedAddressId(prevId => {
          if (prevId && mapped.some((a: SavedAddress) => a.id === prevId)) {
            return prevId;
          }
          const defaultAddr = mapped.find((a: SavedAddress) => a.isDefault) || mapped[0];
          return defaultAddr ? defaultAddr.id : '';
        });
      } else {
        addressesRef.current = [];
        setAddresses([]);
        setSelectedAddressId('');
        if (partnerId) {
          storage.setJson(`${ADDRESS_STORAGE_KEY}_${partnerId}`, []);
        }
      }
    } catch (err) {
      console.warn('Could not fetch Odoo customer addresses:', err);
      setAddresses([]);
      setSelectedAddressId('');
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, partnerId]);

  useEffect(() => {
    let isMounted = true;

    if (!isAuthenticated || !partnerId) {
      setAddresses([]);
      setSelectedAddressId('');
      setLoading(false);
      return () => {
        isMounted = false;
      };
    }

    const partnerStorageKey = `${ADDRESS_STORAGE_KEY}_${partnerId}`;

    const loadCachedAddresses = async () => {
      try {
        const cached = await storage.getJson<SavedAddress[]>(partnerStorageKey);
        if (cached && Array.isArray(cached) && cached.length > 0 && isMounted) {
          setAddresses(cached);
          const defaultAddr = cached.find((a: SavedAddress) => a.isDefault) || cached[0];
          if (defaultAddr) {
            setSelectedAddressId(prev => prev || defaultAddr.id);
          }
        }
      } catch (cErr) {
        console.warn('Address cache load error:', cErr);
      }
    };

    loadCachedAddresses();
    fetchAddresses();

    return () => {
      isMounted = false;
    };
  }, [partnerId, isAuthenticated, fetchAddresses]);

  useEffect(() => {
    if (isAuthenticated && partnerId && addresses.length > 0) {
      storage.setJson(`${ADDRESS_STORAGE_KEY}_${partnerId}`, addresses);
    }
  }, [addresses, isAuthenticated, partnerId]);

  const addAddress = async (newAddr: Omit<SavedAddress, 'id'>): Promise<SavedAddress> => {
    // Restrict to maximum 5 addresses
    if (addressesRef.current.length >= 5) {
      throw new Error('Maximum limit of 5 addresses reached. Please delete an address to add a new one.');
    }

    const odooPayload = mapSavedAddressToOdooPayload(newAddr);
    const res = await CustomerService.createCustomerAddress(partnerId, odooPayload);
    const newId = res?.result ? String(res.result) : `addr_${Date.now()}`;

    const addressWithId: SavedAddress = {
      ...newAddr,
      id: newId,
    };

    const nextList = newAddr.isDefault
      ? [addressWithId, ...addressesRef.current.map(a => ({ ...a, isDefault: false }))]
      : [addressWithId, ...addressesRef.current];

    addressesRef.current = nextList;
    setAddresses(nextList);

    if (newAddr.isDefault && partnerId) {
      storage.set(`${DEFAULT_ADDRESS_ID_KEY}_${partnerId}`, newId);
    }

    if (newAddr.isDefault || nextList.length === 1) {
      setSelectedAddressId(newId);
    }

    return addressWithId;
  };

  const updateAddress = async (id: string, updatedFields: Partial<SavedAddress>) => {
    const odooPayload = mapSavedAddressToOdooPayload(updatedFields);
    if (id && !isNaN(Number(id))) {
      await CustomerService.updateCustomerAddress(id, odooPayload);
    }

    const nextList = addressesRef.current.map(item => {
      if (String(item.id) === String(id)) {
        return { ...item, ...updatedFields };
      }
      if (updatedFields.isDefault) {
        return { ...item, isDefault: false };
      }
      return item;
    });

    addressesRef.current = nextList;
    setAddresses(nextList);

    if (updatedFields.isDefault && partnerId) {
      storage.set(`${DEFAULT_ADDRESS_ID_KEY}_${partnerId}`, String(id));
    }
  };

  const deleteAddress = async (id: string) => {
    await CustomerService.deleteCustomerAddress(id, partnerId);

    const nextRemaining = addressesRef.current.filter(item => String(item.id) !== String(id));
    addressesRef.current = nextRemaining;
    setAddresses(nextRemaining);

    if (isAuthenticated && partnerId) {
      storage.setJson(`${ADDRESS_STORAGE_KEY}_${partnerId}`, nextRemaining);
    }

    if (String(selectedAddressId) === String(id)) {
      const nextFallback = nextRemaining.find(a => a.isDefault) || nextRemaining[0];
      setSelectedAddressId(nextFallback ? nextFallback.id : '');
    }
  };

  const setDefaultAddress = async (id: string, addressOverride?: SavedAddress) => {
    const targetAddr =
      addressOverride || addressesRef.current.find(item => String(item.id) === String(id));

    if (partnerId && targetAddr) {
      const odooPayload = mapSavedAddressToOdooPayload({ ...targetAddr, isDefault: true });
      await CustomerService.setDefaultAddress(partnerId, odooPayload, id);
    }

    if (partnerId) {
      await storage.set(`${DEFAULT_ADDRESS_ID_KEY}_${partnerId}`, String(id));
    }

    const nextList = addressesRef.current.map(item => ({
      ...item,
      isDefault: String(item.id) === String(id),
    }));
    addressesRef.current = nextList;
    setAddresses(nextList);
    if (isAuthenticated && partnerId) {
      storage.setJson(`${ADDRESS_STORAGE_KEY}_${partnerId}`, nextList);
    }
    setSelectedAddressId(String(id));
  };

  const selectAddress = (id: string) => {
    setSelectedAddressId(String(id));
  };

  const selectAndVerifyAddress = async (id: string, orderId?: number | string | null) => {
    setSelectedAddressId(String(id));
    if (orderId && !isNaN(Number(orderId)) && id && !isNaN(Number(id))) {
      try {
        const res = await CustomerService.selectAndVerifyDeliveryAddress(Number(orderId), Number(id));
        setAddresses(prev =>
          prev.map(a => (String(a.id) === String(id) ? { ...a, isVerified: true } : a)),
        );
        return res;
      } catch (err) {
        console.warn('selectAndVerifyAddress note:', err);
      }
    }
    return null;
  };

  const selectedAddress =
    addresses.find(a => Boolean(selectedAddressId && String(a.id) === String(selectedAddressId))) ||
    addresses.find(a => a.isDefault) ||
    addresses[0] ||
    null;

  return (
    <AddressContext.Provider
      value={{
        addresses,
        selectedAddress,
        loading,
        addAddress,
        updateAddress,
        deleteAddress,
        setDefaultAddress,
        selectAddress,
        selectAndVerifyAddress,
        refreshAddresses: fetchAddresses,
      }}
    >
      {children}
    </AddressContext.Provider>
  );
};

export const useAddress = (): AddressContextType => {
  const context = useContext(AddressContext);
  if (!context) {
    throw new Error('useAddress must be used within an AddressProvider');
  }
  return context;
};
