"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { format } from "date-fns";
import {
  ExternalLink,
  Loader2,
  MessageSquare,
  Package,
  RefreshCw,
  Search,
  ShoppingBag,
} from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useCan } from "@/hooks/use-can";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { OrderCard } from "@/components/orders/order-card";
import type { Order, OrderStatus } from "@/types";

interface CatalogProductRow {
  id: string;
  retailer_id: string;
  title: string;
  description: string | null;
  price: number | null;
  sale_price: number | null;
  currency: string;
  availability: string | null;
  image_url: string | null;
  product_url: string | null;
  category: string | null;
  synced_at: string;
}

const ORDER_STATUSES: OrderStatus[] = [
  "received",
  "confirmed",
  "dispatched",
  "delivered",
  "cancelled",
];

const STATUS_LABEL: Record<OrderStatus, string> = {
  received: "Received",
  confirmed: "Confirmed",
  dispatched: "Dispatched",
  delivered: "Delivered",
  cancelled: "Cancelled",
};

const STATUS_BADGE_CLASS: Record<OrderStatus, string> = {
  received: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  confirmed: "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300",
  dispatched: "border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300",
  delivered: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  cancelled: "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300",
};

function formatPrice(amount: number | null, currency: string): string {
  if (amount === null || !Number.isFinite(Number(amount))) return "—";
  return `${currency || "INR"} ${Number(amount).toLocaleString("en-IN", {
    maximumFractionDigits: 2,
  })}`;
}

function ProductImage({ src, alt }: { src: string | null; alt: string }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) {
    return (
      <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground">
        <Package className="h-6 w-6" />
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => setBroken(true)}
      className="h-20 w-20 shrink-0 rounded-lg border border-border bg-muted object-cover"
    />
  );
}

export default function OrdersPage() {
  const { account } = useAuth();
  const canWrite = useCan("send-messages");
  const accountId = account?.id ?? null;

  const [tab, setTab] = useState<"orders" | "catalog">("orders");

  // Orders state
  const [orders, setOrders] = useState<Order[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<OrderStatus | "all">("all");
  const [orderQuery, setOrderQuery] = useState("");
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);

  // Catalog state (read-only)
  const [products, setProducts] = useState<CatalogProductRow[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [productQuery, setProductQuery] = useState("");

  const fetchOrders = useCallback(async () => {
    if (!accountId) return;
    setOrdersLoading(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("orders")
        .select(
          "id, account_id, conversation_id, contact_id, message_row_id, whatsapp_message_id, catalog_id, customer_note, currency, total_amount, items, status, created_at, updated_at, contact:contacts(id, name, phone, wa_username)",
        )
        .eq("account_id", accountId)
        .order("created_at", { ascending: false })
        .limit(100);

      if (error) throw error;
      const normalized = (data ?? []).map((row) => ({
        ...row,
        contact: Array.isArray(row.contact) ? (row.contact[0] ?? null) : row.contact,
      })) as Order[];
      setOrders(normalized);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load orders");
    } finally {
      setOrdersLoading(false);
    }
  }, [accountId]);

  const fetchProducts = useCallback(async () => {
    if (!accountId) return;
    setCatalogLoading(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("products")
        .select(
          "id, retailer_id, title, description, price, sale_price, currency, availability, image_url, product_url, category, synced_at",
        )
        .eq("account_id", accountId)
        .order("category", { ascending: true })
        .order("title", { ascending: true });

      if (error) throw error;
      setProducts((data ?? []) as CatalogProductRow[]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load catalog");
    } finally {
      setCatalogLoading(false);
    }
  }, [accountId]);

  useEffect(() => {
    void fetchOrders();
    void fetchProducts();
  }, [fetchOrders, fetchProducts]);

  const handleStatusChange = useCallback(
    async (orderId: string, nextStatus: OrderStatus) => {
      if (!canWrite) return;
      setUpdatingOrderId(orderId);
      try {
        const supabase = createClient();
        const { error } = await supabase
          .from("orders")
          .update({ status: nextStatus })
          .eq("id", orderId);
        if (error) throw error;
        setOrders((prev) =>
          prev.map((o) => (o.id === orderId ? { ...o, status: nextStatus } : o)),
        );
        toast.success(`Order marked ${STATUS_LABEL[nextStatus]}`);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not update status");
      } finally {
        setUpdatingOrderId(null);
      }
    },
    [canWrite],
  );

  const handleSyncCatalog = useCallback(async () => {
    setSyncing(true);
    try {
      const res = await fetch("/api/catalog/sync", { method: "POST" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Sync failed (${res.status})`);
      }
      toast.success(`Synced ${json.synced ?? 0} products from feed`);
      await fetchProducts();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Catalog sync failed");
    } finally {
      setSyncing(false);
    }
  }, [fetchProducts]);

  const filteredOrders = useMemo(() => {
    const q = orderQuery.trim().toLowerCase();
    return orders.filter((order) => {
      if (statusFilter !== "all" && order.status !== statusFilter) return false;
      if (!q) return true;
      const contactText = [
        order.contact?.name,
        order.contact?.phone,
        order.contact?.wa_username,
        order.customer_note,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (contactText.includes(q)) return true;
      return (order.items ?? []).some((i) =>
        `${i.name ?? ""} ${i.product_retailer_id}`.toLowerCase().includes(q),
      );
    });
  }, [orders, statusFilter, orderQuery]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.category) set.add(p.category);
    }
    return Array.from(set).sort();
  }, [products]);

  const lastSyncedAt = useMemo(() => {
    let latest: string | null = null;
    for (const p of products) {
      if (!latest || p.synced_at > latest) latest = p.synced_at;
    }
    return latest;
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== "all" && p.category !== categoryFilter) return false;
      if (!q) return true;
      return `${p.title} ${p.description ?? ""} ${p.retailer_id} ${p.category ?? ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [products, categoryFilter, productQuery]);

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight sm:text-2xl">
            <ShoppingBag className="h-5 w-5 text-primary" />
            Orders &amp; Catalog
          </h1>
          <p className="text-sm text-muted-foreground">
            Track WhatsApp catalog orders and view your synced products (read-only).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canWrite && (
            <Button
              onClick={() => void handleSyncCatalog()}
              disabled={syncing}
              size="sm"
            >
              {syncing ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="mr-1.5 h-4 w-4" />
              )}
              {syncing ? "Syncing…" : "Sync products"}
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void fetchOrders();
              void fetchProducts();
            }}
          >
            <RefreshCw className="mr-1.5 h-4 w-4" />
            Refresh
          </Button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-border pb-2">
        <button
          type="button"
          onClick={() => setTab("orders")}
          className={cn(
            "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
            tab === "orders"
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          Orders ({orders.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("catalog")}
          className={cn(
            "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
            tab === "catalog"
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          Catalog ({products.length})
        </button>
      </div>

      {tab === "orders" ? (
        <div className="space-y-4">
          {/* Filters */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setStatusFilter("all")}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                  statusFilter === "all"
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-muted-foreground hover:bg-muted",
                )}
              >
                All
              </button>
              {ORDER_STATUSES.map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setStatusFilter(status)}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                    statusFilter === status
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-muted-foreground hover:bg-muted",
                  )}
                >
                  {STATUS_LABEL[status]}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={orderQuery}
                onChange={(e) => setOrderQuery(e.target.value)}
                placeholder="Search customer or item…"
                className="pl-8"
              />
            </div>
          </div>

          {ordersLoading ? (
            <div className="flex items-center justify-center py-16 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading orders…
            </div>
          ) : filteredOrders.length === 0 ? (
            <Card className="flex flex-col items-center justify-center gap-2 p-10 text-center">
              <ShoppingBag className="h-8 w-8 text-muted-foreground/70" />
              <p className="text-sm font-medium">No orders yet</p>
              <p className="max-w-sm text-xs text-muted-foreground">
                New WhatsApp catalog orders will appear here with product photos,
                descriptions, quantities, and totals.
              </p>
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {filteredOrders.map((order) => {
                const contactLabel =
                  order.contact?.name ||
                  order.contact?.phone ||
                  (order.contact?.wa_username ? `@${order.contact.wa_username}` : "Customer");
                return (
                  <Card key={order.id} className="space-y-3 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">
                          {contactLabel}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {order.contact?.phone && order.contact?.name
                            ? `${order.contact.phone} · `
                            : ""}
                          {format(new Date(order.created_at), "dd MMM yyyy, h:mm a")}
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        {canWrite ? (
                          <select
                            aria-label="Order status"
                            value={order.status}
                            disabled={updatingOrderId === order.id}
                            onChange={(e) =>
                              void handleStatusChange(
                                order.id,
                                e.target.value as OrderStatus,
                              )
                            }
                            className={cn(
                              "rounded-full border px-2.5 py-1 text-xs font-medium outline-none focus:ring-2 focus:ring-primary/40",
                              STATUS_BADGE_CLASS[order.status],
                            )}
                          >
                            {ORDER_STATUSES.map((s) => (
                              <option
                                key={s}
                                value={s}
                                className="bg-background text-foreground"
                              >
                                {STATUS_LABEL[s]}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <Badge
                            variant="outline"
                            className={STATUS_BADGE_CLASS[order.status]}
                          >
                            {STATUS_LABEL[order.status]}
                          </Badge>
                        )}
                      </div>
                    </div>

                    <OrderCard
                      order={{
                        catalog_id: order.catalog_id ?? null,
                        currency: order.currency,
                        total_amount: order.total_amount,
                        customer_note: order.customer_note ?? null,
                        items: order.items ?? [],
                      }}
                    />

                    {order.conversation_id && (
                      <div className="flex justify-end pt-1">
                        <Link
                          href={`/inbox?c=${encodeURIComponent(order.conversation_id)}`}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                          Open chat
                        </Link>
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs text-muted-foreground">
              {lastSyncedAt
                ? `Last synced ${format(new Date(lastSyncedAt), "dd MMM yyyy, h:mm a")} · Read-only mirror of Meta catalog`
                : "Not synced yet. Click Sync products to load items from your feed."}
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={productQuery}
                onChange={(e) => setProductQuery(e.target.value)}
                placeholder="Search products…"
                className="pl-8"
              />
            </div>
          </div>

          {categories.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setCategoryFilter("all")}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                  categoryFilter === "all"
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-muted-foreground hover:bg-muted",
                )}
              >
                All ({products.length})
              </button>
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                    categoryFilter === cat
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-muted-foreground hover:bg-muted",
                  )}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}

          {catalogLoading ? (
            <div className="flex items-center justify-center py-16 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading catalog…
            </div>
          ) : filteredProducts.length === 0 ? (
            <Card className="flex flex-col items-center justify-center gap-2 p-10 text-center">
              <Package className="h-8 w-8 text-muted-foreground/70" />
              <p className="text-sm font-medium">No synced products found</p>
              {canWrite && products.length === 0 && (
                <Button
                  size="sm"
                  onClick={() => void handleSyncCatalog()}
                  disabled={syncing}
                >
                  {syncing ? "Syncing…" : "Sync products now"}
                </Button>
              )}
            </Card>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filteredProducts.map((product) => (
                <Card key={product.id} className="flex gap-3 p-3.5">
                  <ProductImage src={product.image_url} alt={product.title} />
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="line-clamp-2 text-sm font-medium leading-snug">
                      {product.title}
                    </p>
                    {product.description && (
                      <p className="line-clamp-2 text-xs text-muted-foreground">
                        {product.description}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span className="text-xs font-semibold">
                        {formatPrice(
                          product.sale_price ?? product.price,
                          product.currency,
                        )}
                      </span>
                      {product.sale_price !== null &&
                        product.price !== null &&
                        product.sale_price < product.price && (
                          <span className="text-[11px] text-muted-foreground line-through">
                            {formatPrice(product.price, product.currency)}
                          </span>
                        )}
                      {product.availability && (
                        <Badge
                          variant="outline"
                          className={cn(
                            "text-[10px]",
                            product.availability.toLowerCase() === "in stock"
                              ? "border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
                              : "border-red-500/40 text-red-700 dark:text-red-300",
                          )}
                        >
                          {product.availability}
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px] text-muted-foreground">
                      <span className="truncate">
                        {product.category || product.retailer_id}
                      </span>
                      {product.product_url && (
                        <a
                          href={product.product_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex shrink-0 items-center gap-0.5 text-primary hover:underline"
                        >
                          View
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
