import {
  MediaSearchType,
  MediaTimelineView,
  MediaType,
  SmartAlbumRule,
} from "@repo/contracts";

function formatFlatSmartRuleChips(
  rule: SmartAlbumRule | null | undefined,
): string[] {
  if (!rule) return [];
  const chips: string[] = [];

  if (rule.search?.trim()) {
    const modeLabel =
      rule.searchType === MediaSearchType.SEMANTIC
        ? "Semantic ML"
        : rule.searchType === MediaSearchType.FILENAME
          ? "Filename"
          : rule.searchType === MediaSearchType.DESCRIPTION
            ? "Description"
            : rule.searchType === MediaSearchType.PATH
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

export function formatSmartRuleChips(
  rule: SmartAlbumRule | null | undefined,
): string[] {
  if (!rule) return [];
  if (rule.anyOf && rule.anyOf.length > 0) {
    const { anyOf, ...shared } = rule;
    const branchLabels = anyOf
      .map((branch) =>
        formatFlatSmartRuleChips({ ...shared, ...branch, anyOf: undefined }),
      )
      .filter((branchChips) => branchChips.length > 0)
      .map((branchChips) => branchChips.join(" + "));
    return branchLabels.map((label, idx) =>
      idx === 0 ? label : `OR ${label}`,
    );
  }
  return formatFlatSmartRuleChips(rule);
}

export function buildSmartRuleSearchUrl(rule: SmartAlbumRule): string {
  const effectiveRule: SmartAlbumRule =
    rule.anyOf && rule.anyOf.length > 0
      ? { ...rule, ...rule.anyOf[0], anyOf: undefined }
      : rule;
  const params = new URLSearchParams();
  if (effectiveRule.search?.trim()) params.set("q", effectiveRule.search.trim());
  if (
    effectiveRule.searchType &&
    effectiveRule.searchType !== MediaSearchType.CONTEXT
  ) {
    params.set("type", effectiveRule.searchType);
  }
  if (effectiveRule.personIds && effectiveRule.personIds.length > 0) {
    params.set("people", effectiveRule.personIds.join(","));
  }
  if (effectiveRule.mediaType) params.set("media", effectiveRule.mediaType);
  if (effectiveRule.favoriteOnly) params.set("fav", "1");
  if (effectiveRule.hasOcr) params.set("ocr", "1");
  if (effectiveRule.cameraMake) params.set("make", effectiveRule.cameraMake);
  if (effectiveRule.cameraModel) params.set("model", effectiveRule.cameraModel);
  if (effectiveRule.lensModel) params.set("lens", effectiveRule.lensModel);
  if (effectiveRule.locationCountry) params.set("country", effectiveRule.locationCountry);
  if (effectiveRule.locationState) params.set("state", effectiveRule.locationState);
  if (effectiveRule.locationCity) params.set("city", effectiveRule.locationCity);
  if (effectiveRule.dateFrom || effectiveRule.dateTo) {
    params.set("date", "custom");
    if (effectiveRule.dateFrom) params.set("from", effectiveRule.dateFrom);
    if (effectiveRule.dateTo) params.set("to", effectiveRule.dateTo);
  }
  if (effectiveRule.includeArchived) {
    params.set("scope", MediaTimelineView.ARCHIVE);
  }
  const qs = params.toString();
  return qs ? `/search?${qs}` : "/search";
}
