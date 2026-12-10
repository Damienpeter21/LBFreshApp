// src/modules/profile/services/customerService.ts
import { callOdooRpc, callOdooCustomApi, ODOO_CONFIG } from '../../../app/config';

export interface CustomerAddressPayload {
  parentId?: number | string;
  type?: 'contact' | 'delivery' | 'invoice' | 'other';
  name?: string;
  phone?: string;
  mobile?: string;
  street?: string;
  street2?: string;
  city?: string;
  zip?: string;
  stateId?: number;
  countryId?: number;
  state_id?: number | string;
  country_id?: number | string;
  isCompany?: boolean;
  latitude?: number | string;
  longitude?: number | string;
  partner_latitude?: number | string;
  partner_longitude?: number | string;
}

export interface OdooCountry {
  id: number;
  name: string;
  code?: string;
}

export interface OdooState {
  id: number;
  name: string;
  code?: string;
  country_id?: [number, string] | number;
}

export class CustomerService {
  /**
   * Fetches list of countries from Odoo.
   * Model: res.country
   * Method: search_read
   * Fields: ['id', 'name', 'code']
   */
  static async getCountries(): Promise<OdooCountry[]> {
    try {
      const res = await callOdooRpc(
        'res.country',
        'search_read',
        [[]],
        {
          fields: ['id', 'name', 'code'],
          order: 'name asc',
        },
      );
      const list = Array.isArray(res?.result) ? res.result : Array.isArray(res) ? res : [];
      return list;
    } catch (err) {
      console.warn('[CustomerService.getCountries] error:', err);
      return [];
    }
  }

  /**
   * Fetches list of states from Odoo.
   * Model: res.country.state
   * Method: search_read
   * Fields: ['id', 'name', 'code', 'country_id']
   */
  static async getStates(countryId?: number | string | null): Promise<OdooState[]> {
    try {
      const cId = countryId && !isNaN(Number(countryId)) ? Number(countryId) : null;
      const domain = cId ? [[['country_id', '=', cId]]] : [[]];

      const res = await callOdooRpc(
        'res.country.state',
        'search_read',
        domain,
        {
          fields: ['id', 'name', 'code', 'country_id'],
          order: 'name asc',
        },
      );
      const list = Array.isArray(res?.result) ? res.result : Array.isArray(res) ? res : [];
      return list;
    } catch (err) {
      console.warn('[CustomerService.getStates] error:', err);
      return [];
    }
  }

  /**
   * Fetches customer existing delivery addresses.
   * Postman: "Fetch customer Exsisting delivery address"
   * Endpoint: /api/delivery/address/list
   */
  static async fetchDeliveryAddressList(
    orderId?: number | string | null,
    partnerId?: number | string | null,
  ): Promise<any> {
    try {
      const params: Record<string, any> = {};
      if (orderId && !isNaN(Number(orderId))) {
        params.order_id = Number(orderId);
      }
      if (partnerId && !isNaN(Number(partnerId))) {
        params.partner_id = Number(partnerId);
      }

      const res = await callOdooCustomApi('/api/delivery/address/list', params);
      const rawList = Array.isArray(res?.result)
        ? res.result
        : Array.isArray(res?.result?.addresses)
          ? res.result.addresses
          : Array.isArray(res?.result?.address_list)
            ? res.result.address_list
            : Array.isArray(res?.result?.delivery_addresses)
              ? res.result.delivery_addresses
              : [];

      if (rawList.length > 0) {
        return { result: rawList };
      }
    } catch (apiErr) {
      console.warn('/api/delivery/address/list API note, falling back to ORM:', apiErr);
    }

    // Fallback to standard ORM search_read
    return CustomerService.getCustomerAddresses(partnerId);
  }

  /**
   * Selects and verifies a delivery address on a sale order.
   * Postman: "SELECT & VERIFY DELIVERY ADDRESS ON SALE ORDER"
   * Endpoint: /api/delivery/address/select_and_verify
   */
  static async selectAndVerifyDeliveryAddress(
    orderId: number | string,
    addressId: number | string,
  ): Promise<any> {
    try {
      const res = await callOdooCustomApi('/api/delivery/address/select_and_verify', {
        order_id: Number(orderId),
        address_id: Number(addressId),
      });
      return res;
    } catch (apiErr) {
      console.warn('/api/delivery/address/select_and_verify note, falling back to write:', apiErr);
      return callOdooRpc(
        'sale.order',
        'write',
        [
          [Number(orderId)],
          {
            partner_shipping_id: Number(addressId),
            partner_invoice_id: Number(addressId),
          },
        ],
      );
    }
  }

  /**
   * Fetches customer addresses including main contact and delivery children.
   * Postman: "GET Customer Addresses" (Customer item 2) & "Multi Delivery address" (Customer item 8)
   */
  static async getCustomerAddresses(partnerId?: number | string | null): Promise<any> {
    if (!partnerId) {
      return { result: [] };
    }
    const pid = Number(partnerId);
    if (!pid || isNaN(pid)) {
      return { result: [] };
    }

    const domain = [
      [
        '|',
        '&', ['id', '=', pid], ['type', 'in', ['contact', 'delivery']],
        '&', ['parent_id', '=', pid], ['type', '=', 'delivery'],
      ],
    ];

    const fieldsWithGeo = [
      'id',
      'name',
      'type',
      'street',
      'street2',
      'city',
      'state_id',
      'zip',
      'country_id',
      'phone',
      'mobile',
      'is_company',
      'contact_address_inline',
      'latitude',
      'longitude',
      'partner_latitude',
      'partner_longitude',
    ];

    try {
      return await callOdooRpc('res.partner', 'search_read', domain, { fields: fieldsWithGeo });
    } catch {
      try {
        return await callOdooRpc('res.partner', 'search_read', domain, {
          fields: [
            'id',
            'name',
            'type',
            'street',
            'street2',
            'city',
            'state_id',
            'zip',
            'country_id',
            'phone',
            'mobile',
            'is_company',
            'contact_address_inline',
            'latitude',
            'longitude',
          ],
        });
      } catch {
        return await callOdooRpc('res.partner', 'search_read', domain, {
          fields: [
            'id',
            'name',
            'type',
            'street',
            'street2',
            'city',
            'state_id',
            'zip',
            'country_id',
            'phone',
            'mobile',
            'is_company',
            'contact_address_inline',
          ],
        });
      }
    }
  }

  /**
   * Builds a clean `res.partner` field dictionary directly from caller payload
   * without injecting any hardcoded fallback city/zip/country/name values.
   */
  private static buildPartnerAddressValues(
        payload: Partial<CustomerAddressPayload>,
        options?: { defaultType?: 'contact' | 'delivery' | 'invoice' | 'other'; omitType?: boolean },
      ): Record<string, any> {
    const data: Record<string, any> = {};

    if (!options?.omitType && (payload.type || options?.defaultType)) {
      data.type = payload.type || options?.defaultType;
    }
    if (payload.name && payload.name.trim()) data.name = payload.name.trim();
    if (payload.street && payload.street.trim()) data.street = payload.street.trim();
    if (payload.street2 !== undefined) data.street2 = payload.street2;
    if (payload.city && payload.city.trim()) data.city = payload.city.trim();
    if (payload.zip && payload.zip.trim()) data.zip = payload.zip.trim();
    if (payload.phone && payload.phone.trim()) data.phone = payload.phone.trim();
    if (payload.mobile && payload.mobile.trim()) data.mobile = payload.mobile.trim();

    const latRaw = payload.latitude ?? payload.partner_latitude;
    const lonRaw = payload.longitude ?? payload.partner_longitude;
    const latNum =
      latRaw !== undefined &&
        latRaw !== null &&
        Number.isFinite(Number(latRaw)) &&
        Number(latRaw) !== 0
        ? Number(Number(latRaw).toFixed(7))
        : undefined;
    const lonNum =
      lonRaw !== undefined &&
        lonRaw !== null &&
        Number.isFinite(Number(lonRaw)) &&
        Number(lonRaw) !== 0
        ? Number(Number(lonRaw).toFixed(7))
        : undefined;

    if (latNum !== undefined) {
      data.latitude = latNum;
      data.partner_latitude = latNum;
    }
    if (lonNum !== undefined) {
      data.longitude = lonNum;
      data.partner_longitude = lonNum;
    }

    const cId = payload.country_id ?? payload.countryId;
    if (cId !== undefined && cId !== null && cId !== '') {
      const numCId = Number(cId);
      data.country_id = !isNaN(numCId) ? numCId : cId;
    }

    const sId = payload.state_id ?? payload.stateId;
    if (sId !== undefined && sId !== null && sId !== '') {
      const numSId = Number(sId);
      data.state_id = !isNaN(numSId) ? numSId : sId;
    }

    return data;
  }

  /**
   * Executes a `res.partner` write/create RPC with safe fallback if the backend
   * lacks either `latitude`/`longitude` or `partner_latitude`/`partner_longitude`.
   */
  private static async executeWithGeoFieldFallback<T>(
    baseValues: Record<string, any>,
    executor: (values: Record<string, any>) => Promise<T>,
  ): Promise<T> {
    try {
      return await executor(baseValues);
    } catch (rpcErr: any) {
      const errStr = String(rpcErr?.message || rpcErr || '');
      if (errStr.includes('latitude') || errStr.includes('longitude')) {
        const onlyPartnerGeo = { ...baseValues };
        delete onlyPartnerGeo.latitude;
        delete onlyPartnerGeo.longitude;
        try {
          return await executor(onlyPartnerGeo);
        } catch {
          const onlyCustomGeo = { ...baseValues };
          delete onlyCustomGeo.partner_latitude;
          delete onlyCustomGeo.partner_longitude;
          try {
            return await executor(onlyCustomGeo);
          } catch {
            delete onlyCustomGeo.latitude;
            delete onlyCustomGeo.longitude;
            return await executor(onlyCustomGeo);
          }
        }
      }
      throw rpcErr;
    }
  }

  /**
   * Creates a new delivery address for the customer.
   * Postman: "POST Customer Address" (Customer item 3)
   */
  static async createCustomerAddress(
    partnerId: number | string | null | undefined,
    payload: CustomerAddressPayload,
  ): Promise<any> {
    const pid = Number(partnerId);
    if (!pid || isNaN(pid)) {
      throw new Error('Valid customer partner ID is required to save address');
    }

    const partnerData: Record<string, any> = {
      parent_id: pid,
      ...CustomerService.buildPartnerAddressValues(payload, { defaultType: 'delivery' }),
    };

    return CustomerService.executeWithGeoFieldFallback(partnerData, vals =>
      callOdooRpc('res.partner', 'create', [vals]),
    );
  }

  /**
   * Updates an existing customer address.
   * Postman: "PUT Customer Address" (Customer item 4)
   */
  static async updateCustomerAddress(
    addressId: number | string,
    payload: Partial<CustomerAddressPayload>,
  ): Promise<any> {
      const idNum = Number(addressId);
      if (!Number.isInteger(idNum) || idNum <= 0) {
        throw new Error('Valid delivery address ID is required to update address');
      }

      const updateData = CustomerService.buildPartnerAddressValues(payload);

      return CustomerService.executeWithGeoFieldFallback(updateData, vals =>
        callOdooRpc('res.partner', 'write', [[idNum], vals]),
      );
    }

  /**
   * Deletes a customer delivery address in Odoo (`res.partner` `unlink`).
   * Matches JSON-RPC: execute_kw(db, uid, password, 'res.partner', 'unlink', [[id]])
   *
   * - Guards against unlinking the customer's main account partner record (`parentPartnerId`).
   * - Treats `MissingError` (already removed on server) as deleted cleanly.
   * - When a child delivery partner is referenced by historical sale orders, pickings, or
   *   invoices (`ForeignKeyViolation` / restrict constraint), safely archives it (`active: false`)
   *   so it disappears from delivery address lists without corrupting order history.
   */
  static async deleteCustomerAddress(
      addressId: number | string,
      parentPartnerId?: number | string | null,
    ): Promise<boolean> {
    const rawId = String(addressId || '').trim();
    if (rawId.startsWith('addr_')) {
      return true;
    }

    const idNum = Number(rawId);
    if (!Number.isInteger(idNum) || idNum <= 0) {
      throw new Error('Invalid delivery address ID.');
    }

    const parentNum =
      parentPartnerId !== undefined && parentPartnerId !== null && parentPartnerId !== ''
        ? Number(parentPartnerId)
        : null;
    if (parentNum && Number.isInteger(parentNum) && idNum === parentNum) {
      throw new Error(
        'Your primary account contact address cannot be deleted. You can edit its details instead.',
      );
    }

    try {
      const res = await callOdooRpc('res.partner', 'unlink', [[idNum]]);
      if (res?.result === false) {
        throw new Error('Server could not delete this delivery address.');
      }
      return true;
    } catch (rpcErr: any) {
      const msg = String(rpcErr?.message || rpcErr || '');
      const lower = msg.toLowerCase();

      // Record already deleted on Odoo server
      if (
        lower.includes('does not exist or has been deleted') ||
        lower.includes('missingerror')
      ) {
        return true;
      }

      // Referenced by historical sales orders, deliveries, or invoices -> safely archive child address
      const isConstraintError =
        lower.includes('foreign key') ||
        lower.includes('foreignkeyviolation') ||
        lower.includes('still referenced') ||
        lower.includes('cannot delete') ||
        lower.includes('cannot be deleted') ||
        lower.includes('validationerror') ||
        lower.includes('usererror') ||
        lower.includes('sale.order') ||
        lower.includes('stock.picking') ||
        lower.includes('account.move');

      if (isConstraintError) {
        const readRes = await callOdooRpc('res.partner', 'read', [[idNum]], {
          fields: ['id', 'parent_id', 'type'],
        });
        const record = Array.isArray(readRes?.result) ? readRes.result[0] : null;
        if (!record) {
          return true;
        }
        // Only archive child delivery records — never archive the user's primary account partner
        if (record.parent_id && (!parentNum || Number(record.id) !== parentNum)) {
          await callOdooRpc('res.partner', 'write', [[idNum], { active: false }]);
          return true;
        }
        throw new Error(
          'Your primary account contact address cannot be deleted because it is linked to your profile.',
        );
      }

      throw rpcErr;
    }
  }

  /**
   * Sets/writes the customer's default delivery address on the parent `res.partner`
   * using Odoo One2many `child_ids` command tuples (`execute_kw` `res.partner.write`):
   * - `[0, 0, values]`: Create a new child delivery address when `existingAddressId` is omitted.
   * - `[1, ID, values]`: Update an existing child delivery address under `partnerId`.
   * - `[2, ID, 0]` / `[3, ID, 0]`: Handled by delete/detach operations.
   *
   * Zero hardcoded IDs or default city/street/zip values are injected.
   */
  static async setDefaultAddress(
    partnerId: number | string | null | undefined,
      addressPayload: CustomerAddressPayload,
        existingAddressId ?: number | string | null,
  ): Promise < any > {
      const pid = Number(partnerId);
      if(!Number.isInteger(pid) || pid <= 0) {
      throw new Error('Valid customer partner ID is required to set default address');
    }

    const existingId =
      existingAddressId !== undefined && existingAddressId !== null && existingAddressId !== ''
        ? Number(existingAddressId)
        : NaN;

    // If the address being marked default is the primary partner record itself,
    // update its contact fields directly rather than nesting self inside child_ids.
    if (Number.isInteger(existingId) && existingId === pid) {
      const contactValues = CustomerService.buildPartnerAddressValues(addressPayload, {
        omitType: true,
      });
      if (Object.keys(contactValues).length === 0) {
        return true;
      }
      return CustomerService.executeWithGeoFieldFallback(contactValues, vals =>
        callOdooRpc('res.partner', 'write', [[pid], vals]),
      );
    }

    const childValues = CustomerService.buildPartnerAddressValues(addressPayload, {
      defaultType: 'delivery',
    });

    const commandTuple: [number, number, Record<string, any>] =
      Number.isInteger(existingId) && existingId > 0
        ? [1, existingId, childValues]
        : [0, 0, childValues];

    return CustomerService.executeWithGeoFieldFallback(childValues, vals =>
      callOdooRpc('res.partner', 'write', [
        [pid],
        {
          child_ids: [[commandTuple[0], commandTuple[1], vals]],
        },
      ]),
    );
  }

  /**
   * Detaches a child address from its parent partner (`[3, ID, 0]`) without deleting it.
   */
  static async detachChildAddress(
    partnerId: number | string | null | undefined,
    childAddressId: number | string,
  ): Promise<any> {
    const pid = Number(partnerId);
    const childId = Number(childAddressId);
    if (!Number.isInteger(pid) || pid <= 0 || !Number.isInteger(childId) || childId <= 0) {
      throw new Error('Valid parent partner ID and child address ID are required');
    }
    if (pid === childId) {
      throw new Error('Cannot detach primary partner record from itself');
    }

    return callOdooRpc('res.partner', 'write', [
      [pid],
      {
        child_ids: [[3, childId, 0]],
      },
    ]);
  }

  /**
   * Updates customer profile details on res.partner.
   * Postman: "PUT Update Customer" (Customer item 1)
   */
  static async updateCustomerProfile(
    partnerId: number | string,
    data: { name?: string; email?: string; phone?: string },
  ): Promise<any> {
    const pid = Number(partnerId);
    if (!pid || isNaN(pid)) return;
    return callOdooRpc('res.partner', 'write', [[pid], data]);
  }

  /**
   * Fetches user profile from res.users.
   * Postman: "GET My Profile" (Authentication item 5)
   */
  static async getUserProfile(userId: number | string): Promise<any> {
    const uid = Number(userId || ODOO_CONFIG.UID);
    return callOdooRpc(
      'res.users',
      'search_read',
      [[['id', '=', uid]]],
      {
        fields: [
          'id',
          'name',
          'login',
          'email',
          'partner_id',
          'phone',
          'company_id',
          'company_ids',
        ],
        limit: 1,
      },
    );
  }

  /**
   * Updates user profile in res.users.
   * Postman: "PUT My Profile" (Authentication item 7)
   */
  static async updateUserProfile(
    userId: number | string,
    data: { name?: string; phone?: string },
  ): Promise<any> {
    const uid = Number(userId || ODOO_CONFIG.UID);
    return callOdooRpc('res.users', 'write', [[uid], data]);
  }
}
