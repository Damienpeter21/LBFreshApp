import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { API_SETTINGS } from '../../../app/config';
import { storage } from '../../../storage/AsyncStorage';
import { useAuth } from '../../auth';
import { CartService } from '../services/cartService';
import { CartContextType, CartItem } from '../types/cart';
import { Product } from '../types/product';
import { mapOdooProductToProduct } from '../utils/productMapper';

const getCartStorageKey = (pid?: number | string | null) =>
  pid ? `@lb_fresh_cart_items_${pid}` : '@lb_fresh_cart_items_guest';
const getCartOrderIdKey = (pid?: number | string | null) =>
  pid ? `@lb_fresh_cart_order_id_${pid}` : '@lb_fresh_cart_order_id_guest';

const CartContext = createContext<CartContextType | undefined>(undefined);
let ensureDraftLockPromise: Promise<number | null> | null = null;

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isAuthenticated } = useAuth();
  const partnerId = user?.partnerId || user?.id;

  const [items, setItems] = useState<CartItem[]>([]);
  const [cartOrderId, setCartOrderId] = useState<number | null>(null);
  const [serverMinOrderAmount, setServerMinOrderAmount] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(Boolean(isAuthenticated && partnerId));

  const itemsRef = useRef<CartItem[]>(items);
  itemsRef.current = items;

  const cartOrderIdRef = useRef<number | null>(cartOrderId);
  cartOrderIdRef.current = cartOrderId;

  const syncOrderLinesToLocalItems = async (orderId: number) => {
    try {
      const detailRes = await CartService.fetchCartDetails(orderId);
      const orderObj = Array.isArray(detailRes?.result) ? detailRes.result[0] : null;
      const lineIds = Array.isArray(orderObj?.order_line) ? orderObj.order_line : [];
      if (lineIds.length === 0) return;

      const linesRes = await CartService.getOrderLines(lineIds);
      const rawLines = Array.isArray(linesRes?.result) ? linesRes.result : [];
      if (rawLines.length === 0) return;

      const resolvedCart = await CartService.resolveVariantIds(
        itemsRef.current.map(it => ({
          productId: Number(it.product.id),
          templateId: it.product.templateId ? Number(it.product.templateId) : undefined,
          name: it.product.name,
          quantity: it.quantity,
          priceUnit: it.product.price,
        })),
      );

      const lineByProductId = new Map<number, number>();
      rawLines.forEach((l: any) => {
        const pId = Array.isArray(l.product_id) ? l.product_id[0] : l.product_id;
        if (pId && l.id) {
          lineByProductId.set(Number(pId), Number(l.id));
        }
      });

      const nextItems = itemsRef.current.map((it, idx) => {
        const resolvedPid = resolvedCart[idx]?.productId ?? Number(it.product.id);
        const matchedLineId =
          lineByProductId.get(Number(resolvedPid)) ?? lineByProductId.get(Number(it.product.id));
        return matchedLineId ? { ...it, lineId: matchedLineId } : it;
      });
      itemsRef.current = nextItems;
      setItems(nextItems);
      await persistItems(nextItems);
    } catch (err) {
      console.warn('syncOrderLinesToLocalItems note:', err);
    }
  };

  const ensureActiveDraftOrder = async (options?: {
    shippingId?: number;
    carrierId?: number;
    clientOrderRef?: string;
    forceNew?: boolean;
  }): Promise<number | null> => {
    if (!isAuthenticated || !partnerId || itemsRef.current.length === 0) {
      return null;
    }

    if (ensureDraftLockPromise && !options?.forceNew) {
      return ensureDraftLockPromise;
    }

    const runEnsure = async (): Promise<number | null> => {
      const pid = Number(partnerId);
      if (!pid || isNaN(pid)) return null;
      const oKey = getCartOrderIdKey(pid);

      let candidateId = !options?.forceNew ? cartOrderIdRef.current : null;
      if (!candidateId && !options?.forceNew) {
        const storedId = await storage.getString(oKey);
        if (storedId && !isNaN(Number(storedId)) && Number(storedId) > 0) {
          candidateId = Number(storedId);
        }
      }

      if (candidateId && !options?.forceNew) {
        try {
          const detailRes = await CartService.fetchCartDetails(candidateId);
          const activeOrder = Array.isArray(detailRes?.result) ? detailRes.result[0] : null;
          const orderPartnerId = Array.isArray(activeOrder?.partner_id)
            ? activeOrder.partner_id[0]
            : activeOrder?.partner_id;

          if (
            activeOrder &&
            activeOrder.state === 'draft' &&
            (!orderPartnerId || Number(orderPartnerId) === pid) &&
            Array.isArray(activeOrder.order_line) &&
            activeOrder.order_line.length === itemsRef.current.length
          ) {
            const linesRes = await CartService.getOrderLines(activeOrder.order_line);
            const rawLines = Array.isArray(linesRes?.result) ? linesRes.result : [];
            const resolvedCart = await CartService.resolveVariantIds(
              itemsRef.current.map(it => ({
                productId: Number(it.product.id),
                templateId: it.product.templateId ? Number(it.product.templateId) : undefined,
                name: it.product.name,
                quantity: it.quantity,
                priceUnit: it.product.price,
              })),
            );
            const cartProductMap = new Map(resolvedCart.map(it => [it.productId, it.quantity]));
            const allMatch =
              rawLines.length === resolvedCart.length &&
              rawLines.every((l: any) => {
                const pId = Array.isArray(l.product_id) ? l.product_id[0] : l.product_id;
                return cartProductMap.get(Number(pId)) === Number(l.product_uom_qty);
              });

            if (allMatch) {
              cartOrderIdRef.current = candidateId;
              setCartOrderId(candidateId);
              await storage.set(oKey, String(candidateId));
              if (options?.shippingId) {
                try {
                  await CartService.updateSaleOrderShipping(
                    candidateId,
                    options.shippingId,
                    options.carrierId,
                    options.clientOrderRef,
                  );
                } catch {}
              }
              return candidateId;
            }
          }

          // Candidate order is missing, confirmed/cancelled, belongs to another partner, or has stale lines
          CartService.invalidateRecentOrder(candidateId);
          if (activeOrder && activeOrder.state === 'draft') {
            try {
              await CartService.clearCart(candidateId);
            } catch {}
          }
        } catch (chkErr) {
          console.warn('ensureActiveDraftOrder verify candidate note:', chkErr);
        }
      } else if (cartOrderIdRef.current && options?.forceNew) {
        CartService.invalidateRecentOrder(cartOrderIdRef.current);
      }

      cartOrderIdRef.current = null;
      setCartOrderId(null);
      await storage.delete(oKey);

      try {
        const createRes = await CartService.createSaleOrder({
          partnerId: pid,
          partnerShippingId: options?.shippingId || pid,
          partnerInvoiceId: options?.shippingId || pid,
          carrierId: options?.carrierId,
          clientOrderRef: options?.clientOrderRef,
          forceNew: true,
          items: itemsRef.current.map(item => ({
            productId: Number(item.product.id) || 1,
            templateId: item.product.templateId ? Number(item.product.templateId) : undefined,
            name: item.product.name,
            quantity: item.quantity,
            priceUnit: item.product.price,
          })),
        });

        if (createRes?.result && typeof createRes.result === 'number') {
          const newOrderId = Number(createRes.result);
          cartOrderIdRef.current = newOrderId;
          setCartOrderId(newOrderId);
          await storage.set(oKey, String(newOrderId));

          if (options?.carrierId) {
            try {
              await CartService.calculateShipping(newOrderId, options.carrierId);
            } catch {}
          }

          await syncOrderLinesToLocalItems(newOrderId);
          return newOrderId;
        }
      } catch (createErr) {
        console.warn('ensureActiveDraftOrder createSaleOrder note:', createErr);
      }

      return null;
    };

    const promise = runEnsure().finally(() => {
      if (ensureDraftLockPromise === promise) {
        ensureDraftLockPromise = null;
      }
    });
    ensureDraftLockPromise = promise;
    return promise;
  };

  const validateMinimumOrder = async (): Promise<{
    valid: boolean;
    minAmount?: number;
    message?: string;
    orderNotFound?: boolean;
  }> => {
    let currentOrderId = cartOrderIdRef.current;
    if (!currentOrderId && itemsRef.current.length > 0) {
      currentOrderId = await ensureActiveDraftOrder();
    }
    if (!currentOrderId) {
      return { valid: true };
    }
    try {
      let res = await CartService.validateMinimumOrder(currentOrderId);
      if (res.orderNotFound && itemsRef.current.length > 0) {
        CartService.invalidateRecentOrder(currentOrderId);
        const recreatedId = await ensureActiveDraftOrder({ forceNew: true });
        if (recreatedId) {
          res = await CartService.validateMinimumOrder(recreatedId);
        }
      }
      if (res.minAmount !== undefined && !isNaN(Number(res.minAmount))) {
        setServerMinOrderAmount(Number(res.minAmount));
      }
      return {
        valid: res.orderNotFound ? true : res.valid,
        minAmount: res.minAmount,
        message: res.message,
        orderNotFound: res.orderNotFound,
      };
    } catch (err) {
      console.warn('CartContext validateMinimumOrder note:', err);
      return { valid: true };
    }
  };

  // ── Initial Mount & Auth Sync: Restore Local Storage & Sync with Server ──
  useEffect(() => {
    let isMounted = true;

    // Guard: Unauthenticated / guest users must sign in before using cart
    if (!isAuthenticated || !partnerId) {
      setItems([]);
      setCartOrderId(null);
      setIsLoading(false);
      return () => {
        isMounted = false;
      };
    }

    const restoreCart = async () => {
      try {
        setIsLoading(true);
        // 1. Immediately read locally saved items for this authenticated user session
        const uKey = getCartStorageKey(partnerId);
        const oKey = getCartOrderIdKey(partnerId);
        const savedItems = await storage.getJson<CartItem[]>(uKey);
        const savedOrderIdStr = await storage.getString(oKey);

        if (savedItems && Array.isArray(savedItems)) {
          if (isMounted) setItems(savedItems);
        } else if (isMounted) {
          setItems([]);
        }

        let initialOrderId: number | null = null;
        if (savedOrderIdStr) {
          const parsed = Number(savedOrderIdStr);
          if (!isNaN(parsed) && parsed > 0) {
            initialOrderId = parsed;
            if (isMounted) setCartOrderId(parsed);
          }
        }

        // 2. Perform background server reconciliation ONLY for this authenticated user
        setTimeout(async () => {
          if (!isMounted) return;
          try {
            const pid = Number(partnerId);
            if (!pid || isNaN(pid)) return;

            if (initialOrderId) {
              try {
                const detailRes = await CartService.fetchCartDetails(initialOrderId);
                const activeOrder = Array.isArray(detailRes?.result) ? detailRes.result[0] : null;
                const orderPartnerId = Array.isArray(activeOrder?.partner_id)
                  ? activeOrder.partner_id[0]
                  : activeOrder?.partner_id;

                if (
                  (!activeOrder ||
                    activeOrder.state !== 'draft' ||
                    (orderPartnerId && Number(orderPartnerId) !== pid)) &&
                  isMounted
                ) {
                  CartService.invalidateRecentOrder(initialOrderId);
                  setCartOrderId(null);
                  await storage.delete(oKey);
                  initialOrderId = null;
                }
              } catch (vErr) {
                console.warn('Odoo draft cart verification note:', vErr);
              }
            }
          } catch (bgErr) {
            console.warn('Background cart restore note:', bgErr);
          }
        }, 1200);
      } catch (err) {
        console.warn('CartContext restoreCart error:', err);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };

    restoreCart();

    return () => {
      isMounted = false;
    };
  }, [isAuthenticated, partnerId]);

  // ── Helper: Save items to AsyncStorage ──────────────────────────────────
  const persistItems = async (newItems: CartItem[]) => {
    const key = getCartStorageKey(partnerId);
    await storage.setJson(key, newItems);
  };

  // ── Add to Cart (Instant Local + Background Odoo API) ────────────────────
  const addToCart = async (incomingProduct: Product, quantity = 1) => {
    if (!isAuthenticated || !partnerId) {
      return;
    }

    const product = mapOdooProductToProduct(incomingProduct);
    const prodIdStr = String(product.id);

    // 1. Optimistic state & local storage update
    const prevItems = itemsRef.current;
    const idx = prevItems.findIndex(it => String(it.product.id) === prodIdStr);
    let updatedItems: CartItem[];
    let existingItem: CartItem | undefined;

    if (idx > -1) {
      updatedItems = [...prevItems];
      existingItem = updatedItems[idx];
      updatedItems[idx] = {
        ...existingItem,
        quantity: existingItem.quantity + quantity,
      };
    } else {
      const newItem: CartItem = { product, quantity };
      updatedItems = [...prevItems, newItem];
    }

    itemsRef.current = updatedItems;
    setItems(updatedItems);
    await persistItems(updatedItems);

    try {
      const pid = Number(partnerId);
      let activeOrderId = cartOrderIdRef.current;

      if (activeOrderId) {
        if (existingItem?.lineId) {
          // Update line quantity (PUT Update Cart Item)
          await CartService.updateCartItem(
            existingItem.lineId,
            existingItem.quantity + quantity,
          );
        } else {
          // Add new line to existing cart (Post Add to Cart)
          const addRes = await CartService.addCartItem(
            activeOrderId,
            product.id,
            quantity,
            product.templateId,
            product.name,
            product.price,
          );
          if (addRes?.result) {
            const newLineId = Number(addRes.result);
            setItems(curr => {
              const next = curr.map(it =>
                String(it.product.id) === prodIdStr ? { ...it, lineId: newLineId } : it,
              );
              persistItems(next);
              return next;
            });
          }
        }
      } else {
        // No active session draft cart exists, create a fresh draft Sale Order (Create Sale Order)
        const createRes = await CartService.createSaleOrder({
          partnerId: pid,
          items: [
            {
              productId: Number(product.id),
              templateId: product.templateId,
              name: product.name,
              quantity,
              priceUnit: product.price,
            },
          ],
        });

        if (createRes?.result) {
          const newOrderId = Number(createRes.result);
          cartOrderIdRef.current = newOrderId;
          setCartOrderId(newOrderId);
          await storage.set(getCartOrderIdKey(pid), String(newOrderId));

          try {
            const detailRes = await CartService.fetchCartDetails(newOrderId);
            const lines = detailRes?.result?.[0]?.order_line;
            if (Array.isArray(lines) && lines.length > 0) {
              const createdLineId = Number(lines[lines.length - 1]);
              setItems(curr => {
                const next = curr.map(it =>
                  String(it.product.id) === prodIdStr ? { ...it, lineId: createdLineId } : it,
                );
                persistItems(next);
                return next;
              });
            }
          } catch (rErr) {
            console.warn('fetchCartDetails for lineId error:', rErr);
          }
        }
      }
    } catch (apiErr) {
      console.warn('Odoo addToCart API sync note:', apiErr);
    }
  };

  // ── Update Quantity (Instant Local + Background Odoo API) ────────────────
  const updateQuantity = async (productId: string, quantity: number) => {
    if (!isAuthenticated || !partnerId) {
      return;
    }

    const prodIdStr = String(productId);

    if (quantity <= 0) {
      await removeFromCart(productId);
      return;
    }

    let lineIdToUpdate: number | undefined;
    const updatedItems = itemsRef.current.map(item => {
      if (String(item.product.id) === prodIdStr) {
        lineIdToUpdate = item.lineId;
        return { ...item, quantity };
      }
      return item;
    });

    itemsRef.current = updatedItems;
    setItems(updatedItems);
    await persistItems(updatedItems);

    try {
      if (lineIdToUpdate) {
        // PUT Update Cart Item
        await CartService.updateCartItem(lineIdToUpdate, quantity);
      } else if (cartOrderIdRef.current) {
        // Line ID not yet linked, add item
        const addRes = await CartService.addCartItem(
          cartOrderIdRef.current,
          productId,
          quantity,
        );
        if (addRes?.result) {
          const newLineId = Number(addRes.result);
          setItems(curr => {
            const next = curr.map(it =>
              String(it.product.id) === prodIdStr ? { ...it, lineId: newLineId } : it,
            );
            persistItems(next);
            return next;
          });
        }
      }
    } catch (err) {
      console.warn('Odoo updateQuantity API sync note:', err);
    }
  };

  // ── Remove from Cart (Instant Local + Background Odoo API) ───────────────
  const removeFromCart = async (productId: string) => {
    if (!isAuthenticated || !partnerId) {
      return;
    }

    const prodIdStr = String(productId);
    const target = itemsRef.current.find(it => String(it.product.id) === prodIdStr);
    const lineIdToRemove = target?.lineId;
    const updatedItems = itemsRef.current.filter(it => String(it.product.id) !== prodIdStr);

    itemsRef.current = updatedItems;
    setItems(updatedItems);
    await persistItems(updatedItems);

    if (lineIdToRemove) {
      try {
        await CartService.removeCartItem(lineIdToRemove);
      } catch (err) {
        console.warn('Odoo removeCartItem API sync note:', err);
      }
    }
  };

  // ── Clear Cart (Instant Local + Background Odoo API) ─────────────────────
  const clearCart = async (options?: { preserveServerOrder?: boolean }) => {
    const currentOrderId = cartOrderIdRef.current;
    CartService.invalidateRecentOrder(currentOrderId);
    cartOrderIdRef.current = null;
    setItems([]);
    setCartOrderId(null);
    const uKey = getCartStorageKey(partnerId);
    const oKey = getCartOrderIdKey(partnerId);
    await Promise.all([
      storage.delete(uKey),
      storage.delete(oKey),
      storage.delete('@lb_fresh_cart_items'),
      storage.delete('@lb_fresh_cart_order_id'),
    ]);

    // Sync to Odoo API (DELETE Clear Cart - ONLY if authenticated and not preserving a placed order)
    if (!options?.preserveServerOrder && isAuthenticated && partnerId && currentOrderId) {
      try {
        await CartService.clearCart(currentOrderId);
      } catch (err) {
        console.warn('Odoo clearCart API sync note:', err);
      }
    }
  };

  // ── Refresh Cart from API ───────────────────────────────────────────────
  const refreshCartFromApi = async () => {
    if (!isAuthenticated || !partnerId) {
      return;
    }

    try {
      const pid = Number(partnerId);
      const cartsRes = await CartService.fetchAllCarts(pid);
      const draftCarts = Array.isArray(cartsRes?.result) ? cartsRes.result : [];
      if (draftCarts.length > 0) {
        const activeCart = draftCarts[0];
        setCartOrderId(activeCart.id);
        await storage.set(getCartOrderIdKey(partnerId), String(activeCart.id));

        if (Array.isArray(activeCart.order_line) && activeCart.order_line.length > 0) {
          const linesRes = await CartService.fetchCartLines(activeCart.order_line);
          const lines = Array.isArray(linesRes?.result) ? linesRes.result : [];
          if (lines.length > 0) {
            const baseUrl = (API_SETTINGS?.baseUrl || 'https://lbfreshbasket.com').replace(/\/+$/, '');
            const freshItems: CartItem[] = lines.map((line: any) => {
              const prodId = Array.isArray(line.product_id) ? line.product_id[0] : line.product_id;
              const prodName = Array.isArray(line.product_id)
                ? line.product_id[1]
                : line.name || 'Product';
              return {
                product: {
                  id: String(prodId),
                  name: prodName,
                  price: Number(line.price_unit) || 0,
                  originalPrice: Number(line.price_unit) || 0,
                  rating: 0,
                  reviewsCount: 0,
                  imageUrl: `${baseUrl}/web/image/product.product/${prodId}/image_512`,
                  category: 'grocery',
                  unit: '1 pc',
                  inStock: true,
                },
                quantity: Number(line.product_uom_qty) || 1,
                lineId: Number(line.id),
              };
            });
            setItems(freshItems);
            await persistItems(freshItems);
          }
        }
      }
    } catch (err) {
      console.warn('refreshCartFromApi error:', err);
    }
  };

  const totalQuantity = useMemo(() => {
    return items.reduce((sum, item) => sum + item.quantity, 0);
  }, [items]);

  const totalAmount = useMemo(() => {
    const raw = items.reduce((sum, item) => sum + item.product.price * item.quantity, 0);
    return Math.round(raw * 100) / 100;
  }, [items]);

  return (
    <CartContext.Provider
      value={{
        items,
        totalQuantity,
        totalAmount,
        cartOrderId,
        serverMinOrderAmount,
        isLoading,
        addToCart,
        removeFromCart,
        updateQuantity,
        clearCart,
        refreshCartFromApi,
        setCartOrderId,
        ensureActiveDraftOrder,
        validateMinimumOrder,
      }}
    >
      {children}
    </CartContext.Provider>
  );
};

export const useCart = (): CartContextType => {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return context;
};

