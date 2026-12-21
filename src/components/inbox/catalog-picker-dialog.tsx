"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  Loader2,
  Package,
  RefreshCw,
  Send,
  ShoppingBag,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  PRODUCT_LIST_LIMITS,
  truncateSectionTitle,
  validateProductListPayload,
  type ProductListPayload,
} from "@/lib/whatsapp/product-list";

interface MetaProductSet {
  id: string;
  name: string;
  product_count?: number;
}

interface MetaProductItem {
  retailer_id: string;
  name: string;
  description?: string;
  price?: string;
  currency?: string;
  image_url?: string;
  availability?: string;
}

interface SelectedSectionState {
  title: string;
  retailerIds: string[];
}

interface CatalogPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSend: (payload: ProductListPayload) => void;
}

function ProductMiniThumb({ src, alt }: { src?: string; alt: string }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) {
    return (
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded border border-border bg-muted text-muted-foreground">
        <Package className="h-4 w-4" />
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
      className="h-10 w-10 shrink-0 rounded border border-border bg-muted object-cover"
    />
  );
}

export function CatalogPickerDialog({
  open,
  onOpenChange,
  onSend,
}: CatalogPickerDialogProps) {
  const [catalogId, setCatalogId] = useState("");
  const [sets, setSets] = useState<MetaProductSet[]>([]);
  const [setsLoading, setSetsLoading] = useState(false);
  const [setsError, setSetsError] = useState<string | null>(null);

  const [activeSetId, setActiveSetId] = useState<string | null>(null);
  const [productsBySet, setProductsBySet] = useState<Record<string, MetaProductItem[]>>({});
  const [loadingSetId, setLoadingSetId] = useState<string | null>(null);

  // Keyed by Meta product set ID.
  const [selectedSections, setSelectedSections] = useState<
    Record<string, SelectedSectionState>
  >({});

  const [header, setHeader] = useState("Greetings from Udhaya Sports Club");
  const [body, setBody] = useState(
    "Browse our upcoming events and bookings below and tap any item to proceed.",
  );
  const [footer, setFooter] = useState("With love, Udhaya Sports Club");

  const loadSets = useCallback(async () => {
    setSetsLoading(true);
    setSetsError(null);
    try {
      const res = await fetch("/api/catalog/sets", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Failed to load product sets (${res.status})`);
      }
      const list = Array.isArray(json.sets) ? (json.sets as MetaProductSet[]) : [];
      setCatalogId(typeof json.catalog_id === "string" ? json.catalog_id : "");
      setSets(list);
      if (list.length > 0) {
        setActiveSetId((prev) => prev ?? list[0].id);
      }
    } catch (err) {
      setSetsError(err instanceof Error ? err.message : "Could not load product sets");
    } finally {
      setSetsLoading(false);
    }
  }, []);

  const loadSetProducts = useCallback(
    async (setId: string) => {
      if (productsBySet[setId]) return productsBySet[setId];
      setLoadingSetId(setId);
      try {
        const res = await fetch(`/api/catalog/sets/${encodeURIComponent(setId)}/products`, {
          cache: "no-store",
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(json?.error || `Failed to load products (${res.status})`);
        }
        const items = Array.isArray(json.products)
          ? (json.products as MetaProductItem[])
          : [];
        setProductsBySet((prev) => ({ ...prev, [setId]: items }));
        return items;
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to load products");
        return null;
      } finally {
        setLoadingSetId(null);
      }
    },
    [productsBySet],
  );

  useEffect(() => {
    if (open && sets.length === 0 && !setsLoading) {
      void loadSets();
    }
  }, [open, sets.length, setsLoading, loadSets]);

  useEffect(() => {
    if (open && activeSetId && !productsBySet[activeSetId]) {
      void loadSetProducts(activeSetId);
    }
  }, [open, activeSetId, productsBySet, loadSetProducts]);

  // All retailer IDs already picked across ALL sections (Meta forbids duplicates).
  const allSelectedIds = useMemo(() => {
    const ids = new Set<string>();
    for (const sec of Object.values(selectedSections)) {
      for (const rid of sec.retailerIds) ids.add(rid);
    }
    return ids;
  }, [selectedSections]);

  const activeSectionEntries = useMemo(
    () => Object.entries(selectedSections).filter(([, s]) => s.retailerIds.length > 0),
    [selectedSections],
  );

  const toggleProduct = useCallback(
    (set: MetaProductSet, retailerId: string) => {
      setSelectedSections((prev) => {
        const existing = prev[set.id];
        if (existing?.retailerIds.includes(retailerId)) {
          const nextIds = existing.retailerIds.filter((id) => id !== retailerId);
          if (nextIds.length === 0) {
            const copy = { ...prev };
            delete copy[set.id];
            return copy;
          }
          return { ...prev, [set.id]: { ...existing, retailerIds: nextIds } };
        }

        // Reject if product is already in another section.
        for (const [otherSetId, sec] of Object.entries(prev)) {
          if (otherSetId !== set.id && sec.retailerIds.includes(retailerId)) {
            toast.error(`This product is already in "${sec.title}".`);
            return prev;
          }
        }

        const totalCount = Object.values(prev).reduce(
          (sum, s) => sum + s.retailerIds.length,
          0,
        );
        if (totalCount >= PRODUCT_LIST_LIMITS.maxProductsTotal) {
          toast.error(
            `Maximum ${PRODUCT_LIST_LIMITS.maxProductsTotal} products per WhatsApp catalog message.`,
          );
          return prev;
        }

        const sectionCount = Object.values(prev).filter(
          (s) => s.retailerIds.length > 0,
        ).length;
        if (!existing && sectionCount >= PRODUCT_LIST_LIMITS.maxSections) {
          toast.error(
            `Maximum ${PRODUCT_LIST_LIMITS.maxSections} sections per WhatsApp catalog message.`,
          );
          return prev;
        }

        return {
          ...prev,
          [set.id]: {
            title: existing?.title ?? truncateSectionTitle(set.name),
            retailerIds: [...(existing?.retailerIds ?? []), retailerId],
          },
        };
      });
    },
    [],
  );

  const handleAddWholeSet = useCallback(
    async (set: MetaProductSet) => {
      const items = productsBySet[set.id] ?? (await loadSetProducts(set.id));
      if (!items || items.length === 0) return;

      setSelectedSections((prev) => {
        const usedElsewhere = new Set<string>();
        for (const [otherSetId, sec] of Object.entries(prev)) {
          if (otherSetId !== set.id) {
            for (const id of sec.retailerIds) usedElsewhere.add(id);
          }
        }
        const currentTotal = usedElsewhere.size;
        const remainingSlots = PRODUCT_LIST_LIMITS.maxProductsTotal - currentTotal;
        if (remainingSlots <= 0) {
          toast.error(
            `Maximum ${PRODUCT_LIST_LIMITS.maxProductsTotal} products already selected.`,
          );
          return prev;
        }

        const existing = prev[set.id];
        const sectionCount = Object.values(prev).filter(
          (s) => s.retailerIds.length > 0,
        ).length;
        if (!existing && sectionCount >= PRODUCT_LIST_LIMITS.maxSections) {
          toast.error(
            `Maximum ${PRODUCT_LIST_LIMITS.maxSections} sections per message.`,
          );
          return prev;
        }

        const picked = items
          .map((p) => p.retailer_id)
          .filter((rid) => Boolean(rid) && !usedElsewhere.has(rid))
          .slice(0, remainingSlots);

        if (picked.length === 0) {
          toast.info("All products in this set are already included in another section.");
          return prev;
        }
        if (picked.length < items.length) {
          toast.info(
            `Added ${picked.length} of ${items.length} products (respecting the 30-product limit and avoiding duplicates).`,
          );
        }

        return {
          ...prev,
          [set.id]: {
            title: existing?.title ?? truncateSectionTitle(set.name),
            retailerIds: picked,
          },
        };
      });
    },
    [productsBySet, loadSetProducts],
  );

  const handleRenameSection = (setId: string, nextTitle: string) => {
    setSelectedSections((prev) => {
      const existing = prev[setId];
      if (!existing) return prev;
      return {
        ...prev,
        [setId]: {
          ...existing,
          title: nextTitle.slice(0, PRODUCT_LIST_LIMITS.sectionTitleMaxLength),
        },
      };
    });
  };

  const handleRemoveSection = (setId: string) => {
    setSelectedSections((prev) => {
      const copy = { ...prev };
      delete copy[setId];
      return copy;
    });
  };

  const handleSend = () => {
    const payload: ProductListPayload = {
      kind: "product_list",
      catalog_id: catalogId,
      header: header.trim(),
      body: body.trim(),
      footer: footer.trim() || undefined,
      sections: activeSectionEntries.map(([, sec]) => ({
        title: sec.title.trim(),
        product_retailer_ids: sec.retailerIds,
      })),
    };
    const result = validateProductListPayload(payload);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    onSend(payload);
    onOpenChange(false);
  };

  const activeSet = sets.find((s) => s.id === activeSetId) ?? null;
  const activeProducts = activeSetId ? (productsBySet[activeSetId] ?? []) : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShoppingBag className="h-4 w-4 text-primary" />
            Send Catalog Categories
          </DialogTitle>
        </DialogHeader>

        <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1">
          {/* Live counters */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">
            <span className="text-muted-foreground">
              Meta catalog sets (read-only) · Max 10 sections &amp; 30 products
            </span>
            <div className="flex items-center gap-3 font-medium">
              <span>
                {activeSectionEntries.length} / {PRODUCT_LIST_LIMITS.maxSections} sections
              </span>
              <span>
                {allSelectedIds.size} / {PRODUCT_LIST_LIMITS.maxProductsTotal} products
              </span>
            </div>
          </div>

          {/* Message text fields */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="mpm-header" className="text-xs">
                Header ({header.length}/{PRODUCT_LIST_LIMITS.headerMaxLength})
              </Label>
              <Input
                id="mpm-header"
                value={header}
                maxLength={PRODUCT_LIST_LIMITS.headerMaxLength}
                onChange={(e) => setHeader(e.target.value)}
                placeholder="Fresh Fruits & Baskets"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="mpm-footer" className="text-xs">
                Footer optional ({footer.length}/{PRODUCT_LIST_LIMITS.footerMaxLength})
              </Label>
              <Input
                id="mpm-footer"
                value={footer}
                maxLength={PRODUCT_LIST_LIMITS.footerMaxLength}
                onChange={(e) => setFooter(e.target.value)}
                placeholder="Fresh from Chennai"
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="mpm-body" className="text-xs">
              Body ({body.length}/{PRODUCT_LIST_LIMITS.bodyMaxLength})
            </Label>
            <Textarea
              id="mpm-body"
              rows={2}
              value={body}
              maxLength={PRODUCT_LIST_LIMITS.bodyMaxLength}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Browse our categories and tap items to order."
            />
          </div>

          {/* Selected sections summary (editable titles ≤ 24 chars) */}
          {activeSectionEntries.length > 0 && (
            <div className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-3">
              <p className="text-xs font-medium text-foreground">
                Selected sections (section titles max 24 characters)
              </p>
              <div className="space-y-1.5">
                {activeSectionEntries.map(([setId, sec]) => (
                  <div
                    key={setId}
                    className="flex items-center gap-2"
                  >
                    <Input
                      value={sec.title}
                      maxLength={PRODUCT_LIST_LIMITS.sectionTitleMaxLength}
                      onChange={(e) => handleRenameSection(setId, e.target.value)}
                      className="h-8 text-xs"
                    />
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {sec.title.length}/24 · {sec.retailerIds.length} items
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 px-2 text-xs text-muted-foreground hover:text-destructive"
                      onClick={() => handleRemoveSection(setId)}
                    >
                      Remove
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Product sets browser */}
          {setsLoading ? (
            <div className="flex items-center justify-center py-10 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading live product sets from Meta…
            </div>
          ) : setsError ? (
            <div className="space-y-2 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
              <p>{setsError}</p>
              <Button variant="outline" size="sm" onClick={() => void loadSets()}>
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                Retry
              </Button>
            </div>
          ) : sets.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No product sets found in this Meta catalog.
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-[200px_1fr]">
              {/* Left: sets list */}
              <div className="space-y-1">
                {sets.map((set) => {
                  const chosenCount = selectedSections[set.id]?.retailerIds.length ?? 0;
                  return (
                    <button
                      key={set.id}
                      type="button"
                      onClick={() => setActiveSetId(set.id)}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-left text-xs transition-colors",
                        activeSetId === set.id
                          ? "border-primary bg-primary/10 font-medium text-foreground"
                          : "border-border bg-background text-muted-foreground hover:bg-muted",
                      )}
                    >
                      <span className="truncate">{set.name}</span>
                      <span className="shrink-0 text-[11px]">
                        {chosenCount > 0 ? `${chosenCount} ✓` : (set.product_count ?? "")}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Right: products inside selected set */}
              <div className="space-y-2 rounded-lg border border-border p-3">
                {activeSet && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                    <span className="text-xs font-semibold">{activeSet.name}</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => void handleAddWholeSet(activeSet)}
                    >
                      Add section products
                    </Button>
                  </div>
                )}

                {loadingSetId === activeSetId ? (
                  <div className="flex items-center justify-center py-8 text-xs text-muted-foreground">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Loading products…
                  </div>
                ) : activeProducts.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    No products in this set.
                  </p>
                ) : (
                  <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
                    {activeProducts.map((product) => {
                      const inCurrentSet = Boolean(
                        activeSet &&
                          selectedSections[activeSet.id]?.retailerIds.includes(
                            product.retailer_id,
                          ),
                      );
                      const inOtherSet = !inCurrentSet && allSelectedIds.has(product.retailer_id);
                      return (
                        <button
                          key={product.retailer_id}
                          type="button"
                          disabled={inOtherSet}
                          onClick={() =>
                            activeSet && toggleProduct(activeSet, product.retailer_id)
                          }
                          className={cn(
                            "flex w-full items-center gap-2.5 rounded-md border p-2 text-left transition-colors",
                            inCurrentSet
                              ? "border-primary bg-primary/10"
                              : inOtherSet
                                ? "cursor-not-allowed border-border/50 opacity-50"
                                : "border-border hover:bg-muted/60",
                          )}
                        >
                          <ProductMiniThumb src={product.image_url} alt={product.name} />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-medium">
                              {product.name}
                            </p>
                            <p className="truncate text-[11px] text-muted-foreground">
                              {product.price || product.retailer_id}
                              {inOtherSet ? " · Selected in another section" : ""}
                            </p>
                          </div>
                          {inCurrentSet && (
                            <Check className="h-4 w-4 shrink-0 text-primary" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleSend}
            disabled={activeSectionEntries.length === 0 || allSelectedIds.size === 0}
          >
            <Send className="mr-1.5 h-4 w-4" />
            Send catalog ({allSelectedIds.size})
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
