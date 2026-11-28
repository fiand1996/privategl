import { MediaTimelineView, MediaType, SmartAlbumRule } from "@repo/contracts";

export function formatSmartRuleChips(
  rule: SmartAlbumRule | null | undefined,
): string[] {
  if (!rule) return [];
  const chips: string[] = [];

  if (rule.search?.trim()) {
    const modeLabel =
      rule.searchType === "semantic"
        ? "Semantic ML"
        : rule.searchType === "filename"
          ? "Filename"
          : rule.searchType === "description"
            ? "Description"
            : rule.searchType === "path"
              ? "Path"
              : "Context";
    chips.push(`${modeLabel}: "${rule.search.trim()}"`);
  }
  if (rule.favoriteOnly) chips.push("Favorites");
  if (rule.hasOcr) chips.push("Documents & OCR Text");
  if (typeof rule.minRating === "number") chips.push(`${rule.minRating}+ Stars`);
  if (rule.mediaType === MediaType.PHOTO) chips.push("Photos Only");
  if (rule.mediaType === MediaType.VIDEO) chips.push("Videos Only");
  if (rule.personIds && rule.personIds.length > 0) {
    chips.push(
      `${rule.personIds.length} ${rule.personIds.length === 1 ? "Person" : "People"}`,
    );
  }
  if (rule.tagIds && rule.tagIds.length > 0) {
    chips.push(
      `${rule.tagIds.length} ${rule.tagIds.length === 1 ? "Tag" : "Tags"}`,
    );
  }
  const gearParts = [rule.cameraMake, rule.cameraModel, rule.lensModel].filter(
    Boolean,
  );
  if (gearParts.length > 0) {
    chips.push(`Gear: ${gearParts.join(" • ")}`);
  }
  const locationParts = [
    rule.locationCity,
    rule.locationState,
    rule.locationCountry,
  ].filter(Boolean);
  if (locationParts.length > 0) {
    chips.push(`Place: ${locationParts.join(", ")}`);
  }
  if (rule.dateFrom || rule.dateTo) {
    if (rule.dateFrom && rule.dateTo) {
      chips.push(`Date: ${rule.dateFrom} to ${rule.dateTo}`);
    } else if (rule.dateFrom) {
      chips.push(`From ${rule.dateFrom}`);
    } else if (rule.dateTo) {
      chips.push(`Until ${rule.dateTo}`);
    }
  }
  if (rule.includeArchived) chips.push("Archived Scope");

  return chips;
}

export function buildSmartRuleSearchUrl(rule: SmartAlbumRule): string {
  const params = new URLSearchParams();
  if (rule.search?.trim()) params.set("q", rule.search.trim());
  if (rule.searchType && rule.searchType !== "context") {
    params.set("type", rule.searchType);
  }
  if (rule.personIds && rule.personIds.length > 0) {
    params.set("people", rule.personIds.join(","));
  }
  if (rule.mediaType) params.set("media", rule.mediaType);
  if (rule.favoriteOnly) params.set("fav", "1");
  if (rule.hasOcr) params.set("ocr", "1");
  if (rule.cameraMake) params.set("make", rule.cameraMake);
  if (rule.cameraModel) params.set("model", rule.cameraModel);
  if (rule.lensModel) params.set("lens", rule.lensModel);
  if (rule.locationCountry) params.set("country", rule.locationCountry);
  if (rule.locationState) params.set("state", rule.locationState);
  if (rule.locationCity) params.set("city", rule.locationCity);
  if (rule.dateFrom || rule.dateTo) {
    params.set("date", "custom");
    if (rule.dateFrom) params.set("from", rule.dateFrom);
    if (rule.dateTo) params.set("to", rule.dateTo);
  }
  if (rule.includeArchived) {
    params.set("scope", MediaTimelineView.ARCHIVE);
  }
  const qs = params.toString();
  return qs ? `/search?${qs}` : "/search";
}
