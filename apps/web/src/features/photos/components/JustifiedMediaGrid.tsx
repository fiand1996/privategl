import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Heart, Star } from "lucide-react";
import { MediaItemRecord, MediaType } from "@repo/contracts";
import {
  HoverMediaPreview,
  MediaTypeBadge,
  isAnimatedImage,
  useHoverPlay,
} from "./HoverMediaPreview";

interface JustifiedMediaGridProps {
  items: MediaItemRecord[];
  selectedIds: Set<string>;
  targetRowHeight?: number;
  gap?: number;
  onClickItem: (item: MediaItemRecord) => void;
  onSelectItem: (id: string, e: React.MouseEvent) => void;
  onToggleFavorite?: (item: MediaItemRecord, e: React.MouseEvent) => void;
  renderBottomLeftBadge?: (item: MediaItemRecord) => React.ReactNode;
}

interface LayoutRow {
  items: { item: MediaItemRecord; aspect: number }[];
  height: number;
  justified: boolean;
}

function clampAspectRatio(aspect: number | null): number {
  if (!aspect || !Number.isFinite(aspect) || aspect <= 0) return 1.33;
  return Math.min(3.5, Math.max(0.45, aspect));
}

interface JustifiedMediaCardProps {
  item: MediaItemRecord;
  style: React.CSSProperties;
  isSelected: boolean;
  isAnySelected: boolean;
  onClickItem: (item: MediaItemRecord) => void;
  onSelectItem: (id: string, e: React.MouseEvent) => void;
  onToggleFavorite?: (item: MediaItemRecord, e: React.MouseEvent) => void;
  renderBottomLeftBadge?: (item: MediaItemRecord) => React.ReactNode;
}

const JustifiedMediaCard: React.FC<JustifiedMediaCardProps> = ({
  item,
  style,
  isSelected,
  isAnySelected,
  onClickItem,
  onSelectItem,
  onToggleFavorite,
  renderBottomLeftBadge,
}) => {
  const canHoverPlay =
    item.mediaType === MediaType.VIDEO || isAnimatedImage(item);
  const { shouldPlay, onMouseEnter, onMouseLeave } = useHoverPlay(canHoverPlay);

  return (
    <div
      data-media-id={item.id}
      onClick={() => onClickItem(item)}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      style={style}
      className={`group relative overflow-hidden bg-surface cursor-pointer select-none rounded-[2px] transition-all duration-150 ${
        isSelected ? "ring-3 ring-accent shadow-md z-10" : "hover:brightness-95"
      }`}
    >
      <HoverMediaPreview
        item={item}
        thumbnailSize="medium"
        shouldPlay={shouldPlay}
        className="w-full h-full object-cover"
      />

      {/* Top Left Selection Checkbox */}
      <div
        onClick={(e) => onSelectItem(item.id, e)}
        className={`absolute top-2 left-2 z-10 transition-opacity duration-150 ${
          isSelected || isAnySelected
            ? "opacity-100"
            : "opacity-0 group-hover:opacity-100"
        }`}
      >
        <div
          className={`h-5 w-5 rounded-full flex items-center justify-center border transition-all ${
            isSelected
              ? "bg-accent border-accent text-accent-foreground"
              : "bg-overlay/80 border-border-strong hover:border-content-primary text-content-primary backdrop-blur-xs"
          }`}
        >
          {isSelected && <CheckCircle2 className="h-3.5 w-3.5" />}
        </div>
      </div>

      {/* Top Right Favorite Toggle / Indicator */}
      {onToggleFavorite ? (
        <div
          onClick={(e) => onToggleFavorite(item, e)}
          className={`absolute top-2 right-2 z-10 transition-opacity duration-150 ${
            item.isFavorite
              ? "opacity-100"
              : "opacity-0 group-hover:opacity-100"
          }`}
        >
          <div className="p-1 rounded-full bg-overlay/80 hover:bg-overlay text-content-primary backdrop-blur-xs transition-colors">
            <Heart
              className={`h-3.5 w-3.5 ${
                item.isFavorite
                  ? "fill-danger text-danger"
                  : "text-content-primary"
              }`}
            />
          </div>
        </div>
      ) : item.isFavorite ? (
        <div className="absolute top-2 right-2 z-10 p-1 rounded-full bg-overlay/80 text-content-primary backdrop-blur-xs">
          <Heart className="h-3.5 w-3.5 fill-danger text-danger" />
        </div>
      ) : null}

      {/* Bottom Left Custom Badge (or Star Rating Pill) */}
      {renderBottomLeftBadge ? (
        renderBottomLeftBadge(item)
      ) : item.rating > 0 ? (
        <div className="absolute bottom-1.5 left-1.5 z-10 flex items-center gap-0.5 rounded-full bg-overlay/80 px-1.5 py-0.5 text-[10px] font-semibold text-warning backdrop-blur-xs">
          <Star className="h-2.5 w-2.5 fill-warning" />
          <span>{item.rating}</span>
        </div>
      ) : null}

      {/* Bottom Right Video / Animated GIF Badge */}
      <MediaTypeBadge item={item} variant="grid" />
    </div>
  );
};

export const JustifiedMediaGrid: React.FC<JustifiedMediaGridProps> = ({
  items,
  selectedIds,
  targetRowHeight,
  gap = 4,
  onClickItem,
  onSelectItem,
  onToggleFavorite,
  renderBottomLeftBadge,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState<number>(0);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateWidth = () => {
      const next = el.clientWidth;
      if (next > 0) setContainerWidth(next);
    };

    updateWidth();

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        if (w > 0) setContainerWidth(w);
      }
    });
    observer.observe(el);

    return () => observer.disconnect();
  }, []);

  const rows: LayoutRow[] = useMemo(() => {
    const effectiveWidth = containerWidth > 0 ? containerWidth : 960;
    const baseHeight =
      targetRowHeight ??
      (effectiveWidth < 640 ? 145 : effectiveWidth < 1024 ? 185 : 215);

    const computed: LayoutRow[] = [];
    let currentRow: { item: MediaItemRecord; aspect: number }[] = [];
    let sumAspect = 0;

    for (const item of items) {
      const aspect = clampAspectRatio(item.aspectRatio);
      currentRow.push({ item, aspect });
      sumAspect += aspect;

      const availableWidth = Math.max(
        180,
        effectiveWidth - gap * (currentRow.length - 1),
      );

      if (sumAspect * baseHeight >= availableWidth) {
        const rawHeight = availableWidth / sumAspect;
        const clampedHeight = Math.max(
          baseHeight * 0.68,
          Math.min(baseHeight * 1.35, rawHeight),
        );
        computed.push({
          items: currentRow,
          height: clampedHeight,
          justified: true,
        });
        currentRow = [];
        sumAspect = 0;
      }
    }

    // Incomplete trailing row: keep natural aspect widths at baseHeight (never stretch!)
    if (currentRow.length > 0) {
      computed.push({
        items: currentRow,
        height: baseHeight,
        justified: false,
      });
    }

    return computed;
  }, [items, containerWidth, targetRowHeight, gap]);

  const isAnySelected = selectedIds.size > 0;

  return (
    <div
      ref={containerRef}
      className="flex flex-col w-full"
      style={{ gap: `${gap}px` }}
    >
      {rows.map((row, rowIdx) => (
        <div
          key={rowIdx}
          className="flex w-full"
          style={{
            gap: `${gap}px`,
            height: row.justified ? `${Math.round(row.height)}px` : undefined,
          }}
        >
          {row.items.map(({ item, aspect }) => {
            const isSelected = selectedIds.has(item.id);

            const itemStyle: React.CSSProperties = row.justified
              ? {
                  flexGrow: aspect,
                  flexShrink: 1,
                  flexBasis: 0,
                  height: "100%",
                }
              : {
                  width: `${Math.round(aspect * row.height)}px`,
                  height: `${Math.round(row.height)}px`,
                  maxWidth: "100%",
                  flexShrink: 0,
                };

            return (
              <JustifiedMediaCard
                key={item.id}
                item={item}
                style={itemStyle}
                isSelected={isSelected}
                isAnySelected={isAnySelected}
                onClickItem={onClickItem}
                onSelectItem={onSelectItem}
                onToggleFavorite={onToggleFavorite}
                renderBottomLeftBadge={renderBottomLeftBadge}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
};
