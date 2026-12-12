import exifr from "exifr";
import sharp from "sharp";
import { MediaType } from "@repo/contracts";
import { RAW_EXTENSIONS } from "../../../common/constants/media.constants.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { withTimeout } from "../../../common/utils/async.utils.js";
import { NewMediaItemDbRecord } from "../../photos/schema/photo.schema.js";
import { GeocodingService } from "../../photos/service/geocoding.service.js";
import { VideoThumbnailService } from "../../photos/service/video-thumbnail.service.js";
import {
  computeFileHash,
  getMimeType,
  sanitizeExifForJson,
} from "./scanner.helper.js";

const log = createScopedLogger("ScannerMediaHelper");

/** Shared column update payload for full rescans and file-replacement uploads. */
export function buildConflictUpdateSet(record: NewMediaItemDbRecord) {
  return {
    directoryPath: record.directoryPath,
    filename: record.filename,
    relativePath: record.relativePath,
    absolutePath: record.absolutePath,
    mimeType: record.mimeType,
    sizeBytes: record.sizeBytes,
    fileModifiedAt: record.fileModifiedAt,
    hash: record.hash,
    perceptualHash: null,
    width: record.width,
    height: record.height,
    aspectRatio: record.aspectRatio,
    durationSeconds: record.durationSeconds,
    takenAt: record.takenAt,
    latitude: record.latitude,
    longitude: record.longitude,
    locationCity: record.locationCity,
    locationState: record.locationState,
    locationCountry: record.locationCountry,
    locationCountryCode: record.locationCountryCode,
    locationName: record.locationName,
    cameraMake: record.cameraMake,
    cameraModel: record.cameraModel,
    lensModel: record.lensModel,
    focalLength: record.focalLength,
    aperture: record.aperture,
    iso: record.iso,
    shutterSpeed: record.shutterSpeed,
    orientation: record.orientation,
    isAnimated: record.isAnimated,
    isSphere360: record.isSphere360,
    hasThumbnail: record.hasThumbnail,
    metadataJson: record.metadataJson,
    updatedAt: new Date(),
  };
}

interface ExtractedMediaMetadata {
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  isAnimated: boolean;
  isSphere360: boolean;
  takenAt: Date | null;
  cameraMake: string | null;
  cameraModel: string | null;
  lensModel: string | null;
  focalLength: number | null;
  aperture: number | null;
  iso: number | null;
  shutterSpeed: string | null;
  orientation: number;
  latitude: number | null;
  longitude: number | null;
  metadataJson: string | null;
}

const EXIF_PARSE_OPTIONS = {
  tiff: true,
  exif: true,
  gps: true,
  iptc: false,
  xmp: false,
} as const;

const KNOWN_360_CAMERA_REGEX =
  /ricoh\s*theta|insta360|gear\s*360|gopro\s*max|qoocam|kandao/i;

function readXmpTagValue(xmpText: string, tagName: string): string | null {
  const attrRegex = new RegExp(`(?:GPano:)?${tagName}\\s*=\\s*["']([^"']+)["']`, "i");
  const attrMatch = attrRegex.exec(xmpText);
  if (attrMatch?.[1]) return attrMatch[1].trim();

  const elemRegex = new RegExp(
    `<(?:GPano:)?${tagName}>\\s*([^<\\s][^<]*?)\\s*</(?:GPano:)?${tagName}>`,
    "i"
  );
  const elemMatch = elemRegex.exec(xmpText);
  return elemMatch?.[1] ? elemMatch[1].trim() : null;
}

function isSphere360FromXmpText(xmpText: string): boolean {
  const projection = readXmpTagValue(xmpText, "ProjectionType");
  if (!projection || projection.toLowerCase() !== "equirectangular") {
    return false;
  }

  const croppedW = Number(readXmpTagValue(xmpText, "CroppedAreaImageWidthPixels"));
  const fullW = Number(readXmpTagValue(xmpText, "FullPanoWidthPixels"));
  if (
    Number.isFinite(croppedW) &&
    Number.isFinite(fullW) &&
    fullW > 0 &&
    croppedW / fullW < 0.9
  ) {
    return false;
  }

  const croppedH = Number(readXmpTagValue(xmpText, "CroppedAreaImageHeightPixels"));
  const fullH = Number(readXmpTagValue(xmpText, "FullPanoHeightPixels"));
  if (
    Number.isFinite(croppedH) &&
    Number.isFinite(fullH) &&
    fullH > 0 &&
    croppedH / fullH < 0.9
  ) {
    return false;
  }

  return true;
}

function isSphere360FromExifrXmp(xmpObj: Record<string, unknown> | null): boolean {
  if (!xmpObj) return false;
  const gpano =
    xmpObj.GPano && typeof xmpObj.GPano === "object"
      ? (xmpObj.GPano as Record<string, unknown>)
      : xmpObj;
  const projection = gpano.ProjectionType;
  if (typeof projection !== "string" || projection.toLowerCase() !== "equirectangular") {
    return false;
  }
  const croppedW = Number(gpano.CroppedAreaImageWidthPixels);
  const fullW = Number(gpano.FullPanoWidthPixels);
  if (Number.isFinite(croppedW) && Number.isFinite(fullW) && fullW > 0 && croppedW / fullW < 0.9) {
    return false;
  }
  return true;
}

async function extractPhotoMetadata(
  absolutePath: string,
  ext: string,
  state: ExtractedMediaMetadata
): Promise<void> {
  const isRaw = RAW_EXTENSIONS.has(ext);
  let exifData: Record<string, unknown> | null = null;

  if (!isRaw) {
    // Fast header-first inspection via libvips (~2.5ms vs ~170ms disk scan by exifr)
    try {
      const meta = await withTimeout(
        sharp(absolutePath, { failOn: "none", limitInputPixels: false }).metadata(),
        2500,
        null
      );

      if (meta) {
        if (meta.width) state.width = meta.width;
        if (meta.height) state.height = meta.height;
        if (meta.orientation) state.orientation = meta.orientation;
        if (ext === ".gif" || (meta.pages && meta.pages > 1)) {
          state.isAnimated = true;
        }
        if (meta.xmp && meta.xmp.byteLength > 0) {
          const xmpText = meta.xmp.toString("utf8");
          if (isSphere360FromXmpText(xmpText)) {
            state.isSphere360 = true;
          }
        }

        // Parse EXIF purely from extracted in-memory buffer when present
        // (strip 6-byte JPEG APP1 "Exif\0\0" prefix added by libvips/sharp so exifr sees raw TIFF header)
        if (meta.exif && meta.exif.byteLength > 0) {
          const exifBuffer =
            meta.exif.byteLength > 6 &&
            meta.exif.subarray(0, 6).toString("ascii") === "Exif\0\0"
              ? meta.exif.subarray(6)
              : meta.exif;
          try {
            exifData = await exifr.parse(exifBuffer, EXIF_PARSE_OPTIONS);
          } catch {
            // ignore and try bounded disk fallback below
          }
          if (!exifData) {
            try {
              exifData = await withTimeout(
                exifr.parse(absolutePath, EXIF_PARSE_OPTIONS),
                2000,
                null
              );
            } catch {
              // ignore unreadable embedded exif
            }
          }
        }
      }
    } catch {
      // ignore unreadable raster header
    }
  } else {
    // Camera RAW formats: parse EXIF/TIFF IFD headers with strict timeout
    try {
      exifData = await withTimeout(
        exifr.parse(absolutePath, EXIF_PARSE_OPTIONS),
        2500,
        null
      );
    } catch (exifErr) {
      log.debug({ file: absolutePath, exifErr }, "Could not parse RAW EXIF metadata");
    }
  }

  if (exifData) {
    state.metadataJson = sanitizeExifForJson(exifData);

    if (exifData.Make) state.cameraMake = String(exifData.Make).trim();
    if (exifData.Model) state.cameraModel = String(exifData.Model).trim();
    if (exifData.LensModel) state.lensModel = String(exifData.LensModel).trim();
    else if (exifData.Lens) state.lensModel = String(exifData.Lens).trim();
    if (typeof exifData.FocalLength === "number") state.focalLength = exifData.FocalLength;
    if (typeof exifData.FNumber === "number") state.aperture = exifData.FNumber;
    if (typeof exifData.ISO === "number") state.iso = exifData.ISO;
    if (exifData.ExposureTime) state.shutterSpeed = String(exifData.ExposureTime);
    if (typeof exifData.Orientation === "number" && exifData.Orientation >= 1) {
      state.orientation = exifData.Orientation;
    }
    if (typeof exifData.latitude === "number") state.latitude = exifData.latitude;
    if (typeof exifData.longitude === "number") state.longitude = exifData.longitude;

    if (exifData.DateTimeOriginal instanceof Date) {
      state.takenAt = exifData.DateTimeOriginal;
    } else if (exifData.CreateDate instanceof Date) {
      state.takenAt = exifData.CreateDate;
    } else if (exifData.ModifyDate instanceof Date) {
      state.takenAt = exifData.ModifyDate;
    }

    if (!state.width && typeof exifData.ExifImageWidth === "number") {
      state.width = exifData.ExifImageWidth;
    } else if (!state.width && typeof exifData.ImageWidth === "number") {
      state.width = exifData.ImageWidth;
    }
    if (!state.height && typeof exifData.ExifImageHeight === "number") {
      state.height = exifData.ExifImageHeight;
    } else if (!state.height && typeof exifData.ImageHeight === "number") {
      state.height = exifData.ImageHeight;
    }
  }

  // If Camera RAW had no dimensions in EXIF tags, inspect its embedded preview JPEG
  if (isRaw && (!state.width || !state.height)) {
    try {
      const thumbBuf = await withTimeout(exifr.thumbnail(absolutePath), 2000, undefined);
      if (thumbBuf && thumbBuf.byteLength > 0) {
        const thumbMeta = await sharp(Buffer.from(thumbBuf), { failOn: "none" }).metadata();
        if (thumbMeta.width) state.width = thumbMeta.width;
        if (thumbMeta.height) state.height = thumbMeta.height;
      }
    } catch {
      // ignore
    }
  }

  // For ~2:1 images where libvips did not surface XMP (or known 360 cameras),
  // perform a bounded XMP check or 360-camera heuristic.
  if (!state.isSphere360 && state.width && state.height && state.height > 0) {
    const rawRatio =
      state.orientation >= 5 && state.orientation <= 8
        ? state.height / state.width
        : state.width / state.height;
    if (rawRatio >= 1.95 && rawRatio <= 2.05) {
      const cameraLabel = `${state.cameraMake ?? ""} ${state.cameraModel ?? ""}`.trim();
      if (cameraLabel && KNOWN_360_CAMERA_REGEX.test(cameraLabel)) {
        state.isSphere360 = true;
      } else if (!isRaw) {
        try {
          const xmpData = await withTimeout(
            exifr.parse(absolutePath, {
              tiff: false,
              exif: false,
              gps: false,
              iptc: false,
              xmp: true,
            }),
            1500,
            null
          );
          if (isSphere360FromExifrXmp(xmpData as Record<string, unknown> | null)) {
            state.isSphere360 = true;
          }
        } catch {
          // ignore unreadable XMP
        }
      }
    }
  }
}

async function extractVideoMetadata(
  absolutePath: string,
  state: ExtractedMediaMetadata
): Promise<void> {
  try {
    const probe = await VideoThumbnailService.probeVideo(absolutePath, 4000);
    if (probe) {
      if (probe.width) state.width = probe.width;
      if (probe.height) state.height = probe.height;
      if (probe.durationSeconds) state.durationSeconds = probe.durationSeconds;
      if (probe.creationTime && !state.takenAt) state.takenAt = probe.creationTime;
      state.metadataJson = JSON.stringify({
        videoCodec: probe.videoCodec,
        audioCodec: probe.audioCodec,
        pixFmt: probe.pixFmt,
        formatName: probe.formatName,
      });
    }
  } catch {
    // ignore video probe failure cleanly
  }
}

export async function buildMediaRecord(
  id: string,
  spaceId: string,
  libraryId: string,
  absolutePath: string,
  directoryPath: string,
  filename: string,
  relativePath: string,
  mediaType: MediaType,
  ext: string,
  fileStat: { size: number; birthtime: Date; mtime: Date }
): Promise<NewMediaItemDbRecord> {
  const mimeType = getMimeType(ext);
  const hash = await computeFileHash(absolutePath);

  const meta: ExtractedMediaMetadata = {
    width: null,
    height: null,
    durationSeconds: null,
    isAnimated: false,
    isSphere360: false,
    takenAt: null,
    cameraMake: null,
    cameraModel: null,
    lensModel: null,
    focalLength: null,
    aperture: null,
    iso: null,
    shutterSpeed: null,
    orientation: 1,
    latitude: null,
    longitude: null,
    metadataJson: null,
  };

  if (mediaType === MediaType.PHOTO) {
    await extractPhotoMetadata(absolutePath, ext, meta);
  } else if (mediaType === MediaType.VIDEO) {
    await extractVideoMetadata(absolutePath, meta);
  }

  let width = meta.width;
  let height = meta.height;
  let aspectRatio: number | null = null;

  // Account for EXIF rotation (orientations 5-8 swap width & height)
  if (width && height && height > 0) {
    const effectiveWidth = meta.orientation >= 5 && meta.orientation <= 8 ? height : width;
    const effectiveHeight = meta.orientation >= 5 && meta.orientation <= 8 ? width : height;
    width = effectiveWidth;
    height = effectiveHeight;
    aspectRatio = Number((width / height).toFixed(4));
  }

  const takenAt =
    meta.takenAt ??
    (fileStat.birthtime && fileStat.birthtime.getTime() > 0
      ? fileStat.birthtime
      : fileStat.mtime);

  let locationCity: string | null = null;
  let locationState: string | null = null;
  let locationCountry: string | null = null;
  let locationCountryCode: string | null = null;
  let locationName: string | null = null;

  if (meta.latitude !== null && meta.longitude !== null) {
    const resolvedLocation = await GeocodingService.reverseGeocode(
      meta.latitude,
      meta.longitude
    );
    if (resolvedLocation) {
      locationCity = resolvedLocation.city;
      locationState = resolvedLocation.state;
      locationCountry = resolvedLocation.country;
      locationCountryCode = resolvedLocation.countryCode;
      locationName = resolvedLocation.locationName;
    }
  }

  return {
    id,
    spaceId,
    libraryId,
    directoryPath,
    filename,
    relativePath,
    absolutePath,
    mediaType,
    mimeType,
    sizeBytes: fileStat.size,
    width,
    height,
    aspectRatio,
    durationSeconds: meta.durationSeconds,
    takenAt,
    fileCreatedAt: fileStat.birthtime,
    fileModifiedAt: fileStat.mtime,
    hash,
    isFavorite: false,
    rating: 0,
    title: null,
    description: null,
    latitude: meta.latitude,
    longitude: meta.longitude,
    locationCity,
    locationState,
    locationCountry,
    locationCountryCode,
    locationName,
    cameraMake: meta.cameraMake,
    cameraModel: meta.cameraModel,
    lensModel: meta.lensModel,
    focalLength: meta.focalLength,
    aperture: meta.aperture,
    iso: meta.iso,
    shutterSpeed: meta.shutterSpeed,
    orientation: meta.orientation,
    hasThumbnail: false,
    isAnimated: meta.isAnimated,
    isSphere360: meta.isSphere360,
    metadataJson: meta.metadataJson,
    updatedAt: new Date(),
  };
}
