"use client";

import { useState } from "react";
import { Package, ShoppingBag, StickyNote } from "lucide-react";
import { cn } from "@/lib/utils";
import type { OrderPayload } from "@/types";

interface OrderCardProps {
  order: OrderPayload;
  /** Compact styling for inside chat message bubbles. */
  compact?: boolean;
  /** True if rendered inside an agent-filled bubble (orders are normally customer inbound). */
  isAgent?: boolean;
}

function formatMoney(amount: number, currency: string): string {
  const safeAmount = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  return `${currency || "INR"} ${safeAmount.toLocaleString("en-IN", {
    maximumFractionDigits: 2,
  })}`;
}

function ProductThumb({
  src,
  alt,
  compact,
}: {
  src?: string | null;
  alt: string;
  compact?: boolean;
}) {
  const [broken, setBroken] = useState(false);
  const sizeClass = compact ? "h-12 w-12" : "h-14 w-14";

  if (!src || broken) {
    return (
      <div
        className={cn(
          sizeClass,
          "flex shrink-0 items-center justify-center rounded-md border border-border/60 bg-muted text-muted-foreground",
        )}
      >
        <Package className="h-5 w-5" />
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
      className={cn(
        sizeClass,
        "shrink-0 rounded-md border border-border/60 bg-muted object-cover",
      )}
    />
  );
}

export function OrderCard({ order, compact = false, isAgent = false }: OrderCardProps) {
  const items = Array.isArray(order.items) ? order.items : [];
  const itemCount = items.reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);

  return (
    <div
      className={cn(
        "min-w-0 space-y-2.5",
        compact ? "w-full max-w-[300px] sm:max-w-[340px]" : "w-full",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 text-[11px] font-medium",
            isAgent
              ? "bg-primary-foreground/20 text-primary-foreground"
              : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
          )}
        >
          <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
          Order received
        </span>
        {itemCount > 0 && (
          <span
            className={cn(
              "text-[11px]",
              isAgent ? "text-primary-foreground/80" : "text-muted-foreground",
            )}
          >
            {itemCount} {itemCount === 1 ? "item" : "items"}
          </span>
        )}
      </div>

      {items.length > 0 && (
        <div
          className={cn(
            "divide-y rounded-lg border",
            isAgent
              ? "divide-primary-foreground/15 border-primary-foreground/20 bg-primary-foreground/5"
              : "divide-border border-border/80 bg-background/60",
          )}
        >
          {items.map((item, idx) => {
            const title = item.name || item.product_retailer_id;
            const unitPrice = Number(item.item_price) || 0;
            const qty = Number(item.quantity) || 0;
            const lineTotal = Number.isFinite(Number(item.line_total))
              ? Number(item.line_total)
              : unitPrice * qty;

            return (
              <div
                key={`${item.product_retailer_id}-${idx}`}
                className={cn("flex gap-2.5", compact ? "p-2" : "p-3")}
              >
                <ProductThumb src={item.image_url} alt={title} compact={compact} />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="break-words text-sm font-medium leading-snug">
                    {title}
                  </p>
                  {item.description && (
                    <p
                      className={cn(
                        "break-words text-xs leading-snug",
                        compact ? "line-clamp-2" : "line-clamp-3",
                        isAgent
                          ? "text-primary-foreground/75"
                          : "text-muted-foreground",
                      )}
                    >
                      {item.description}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 pt-0.5 text-xs">
                    <span
                      className={cn(
                        isAgent
                          ? "text-primary-foreground/80"
                          : "text-muted-foreground",
                      )}
                    >
                      {qty} × {formatMoney(unitPrice, item.currency)}
                    </span>
                    <span className="font-semibold">
                      {formatMoney(lineTotal, item.currency)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {order.customer_note && (
        <div
          className={cn(
            "flex items-start gap-1.5 rounded-md border px-2.5 py-1.5 text-xs",
            isAgent
              ? "border-primary-foreground/20 bg-primary-foreground/10 text-primary-foreground"
              : "border-border/70 bg-muted/60 text-foreground",
          )}
        >
          <StickyNote className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-70" />
          <span className="whitespace-pre-wrap break-words">
            {order.customer_note}
          </span>
        </div>
      )}

      <div
        className={cn(
          "flex items-center justify-between gap-2 border-t pt-2 text-sm font-semibold",
          isAgent ? "border-primary-foreground/20" : "border-border/70",
        )}
      >
        <span>Total</span>
        <span>{formatMoney(order.total_amount, order.currency)}</span>
      </div>
    </div>
  );
}
