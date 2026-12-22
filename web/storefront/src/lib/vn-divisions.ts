/**
 * Vietnamese administrative divisions (province → district → ward), 63 provinces / 696 districts / 10,035 wards.
 * Source: public GSO-derived dataset (kenzouno1/DiaGioiHanhChinhVN), compacted by the build script in ADR-0023.
 * Province names drop the "Thành phố"/"Tỉnh" prefix ("Hà Nội"): that is how `delivery.allowed_provinces` is written.
 * The JSON (~220 KB) is loaded on demand so only the address screens pay for it.
 */
export interface District {
  /** Full name, e.g. "Quận Thanh Xuân". */
  n: string;
  /** Ward names; empty for island districts that have none. */
  w: string[];
}
export interface Province {
  n: string;
  d: District[];
}

let cache: Promise<Province[]> | null = null;

export function loadDivisions(): Promise<Province[]> {
  cache ??= import('@/data/vn-divisions.json').then((m) =>
    [...(m.default as Province[])].sort((a, b) => a.n.localeCompare(b.n, 'vi')),
  );
  return cache;
}

const PREFIX = /^(thanh pho|tinh|quan|huyen|thi xa|thi tran|phuong|xa|tp)\b\.?\s*/;

/** Lower-case, no diacritics, no administrative prefix, single spaces: "Phường Thanh Xuân Trung" → "thanh xuan trung". */
export function fold(name: string): string {
  const plain = name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.replace(PREFIX, '').trim();
}

/** Finds the entry whose name equals `name` ignoring case, accents and the "Quận/Phường/…" prefix. */
export function matchName<T extends { n: string }>(list: readonly T[], name: string): T | undefined;
export function matchName(list: readonly string[], name: string): string | undefined;
export function matchName(list: readonly (string | { n: string })[], name: string) {
  const want = fold(name);
  if (!want) return undefined;
  return list.find((e) => fold(typeof e === 'string' ? e : e.n) === want);
}

export interface GeocodeComponent {
  long_name: string;
}

export interface ParsedPlace {
  province?: string;
  district?: string;
  ward?: string;
  /** Street-level text found before the first recognised division. */
  detail?: string;
}

const WARD_KIND = /^(phuong|xa|thi tran)\b/;
const DISTRICT_KIND = /^(quan|huyen|thi xa|thanh pho|tp)\b/;
/** Administrative or neighbourhood-group names that are not street text, even when they match no division. */
const NOT_STREET =
  /^(phuong|xa|thi tran|quan|huyen|thi xa|thanh pho|to dan pho|khu pho|thon|xom|ap)\b/;

function plain(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Turns a geocoder's flat component names (street … ward, district, province, country; no types) into our three
 * division levels by matching names against the dataset, searching from the end. Only values that exist in the
 * dataset are returned, so a wrong or foreign component never fills a field with text the customer cannot choose
 * from the selectors. "Phường 1" is never taken for "Quận 1": an explicit ward/district prefix must agree.
 */
export function parsePlace(
  components: readonly GeocodeComponent[],
  tree: readonly Province[],
): ParsedPlace {
  const names = components.map((c) => c.long_name);
  const used = new Set<number>();
  const findLast = <T extends { n: string }>(
    list: readonly T[],
    skip: (plainName: string) => boolean,
  ): { item: T; at: number } | undefined => {
    for (let at = names.length - 1; at >= 0; at--) {
      const name = names[at]!;
      if (used.has(at) || skip(plain(name))) continue;
      const item = matchName(list, name);
      if (item) return { item, at };
    }
    return undefined;
  };

  const out: ParsedPlace = {};
  const province = findLast(tree, () => false);
  if (!province) return out;
  used.add(province.at);
  out.province = province.item.n;
  let firstAt = province.at;

  const district = findLast(province.item.d, (p) => WARD_KIND.test(p));
  if (district) {
    used.add(district.at);
    out.district = district.item.n;
    firstAt = Math.min(firstAt, district.at);
    const ward = findLast(
      district.item.w.map((n) => ({ n })),
      (p) => DISTRICT_KIND.test(p),
    );
    if (ward) {
      used.add(ward.at);
      out.ward = ward.item.n;
      firstAt = Math.min(firstAt, ward.at);
    }
  }
  if (!district) {
    // Since the 2025 reform, OpenStreetMap names the ward right under the province and gives no district
    // ("..., Yên Hoà, Hà Nội"). Read ONLY the component just below the province, and only when that ward name
    // belongs to exactly one district: a street called like a ward, or a name shared by several districts, must
    // not pick a district for the customer.
    const at = province.at - 1;
    const name = names[at];
    if (name !== undefined && !used.has(at) && !DISTRICT_KIND.test(plain(name))) {
      const hits = province.item.d.flatMap((d) => {
        const w = matchName(d.w, name);
        // an explicit "Phường"/"Xã" in the map's name must agree with the dataset's kind ("Phường X" is not "Xã X")
        const kind = /^(phuong|xa|thi tran)\b/.exec(plain(name))?.[1];
        return w && (!kind || plain(w).startsWith(kind)) ? [{ d, w }] : [];
      });
      const only = hits.length === 1 ? hits[0] : undefined;
      if (only) {
        used.add(at);
        out.district = only.d.n;
        out.ward = only.w;
        firstAt = Math.min(firstAt, at);
      }
    }
  }
  const detail = names
    .slice(0, firstAt)
    .filter((name, i) => !used.has(i) && !NOT_STREET.test(plain(name)))
    .join(' ')
    .trim();
  if (detail) out.detail = detail;
  return out;
}
