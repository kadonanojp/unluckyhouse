/**
 * Taiwan News Street & District Extractor + OpenStreetMap Nominatim Geocoder
 * Extracts { county, district, street, category, severity } from Taiwan news headlines/text.
 */

const COUNTY_ALIASES = [
  ['臺北市', '臺北市'], ['台北市', '臺北市'], ['北市', '臺北市'], ['台北', '臺北市'], ['臺北', '臺北市'],
  ['新北市', '新北市'], ['新北', '新北市'],
  ['桃園市', '桃園市'], ['桃園', '桃園市'],
  ['臺中市', '臺中市'], ['台中市', '臺中市'], ['中市', '臺中市'], ['台中', '臺中市'], ['臺中', '臺中市'],
  ['臺南市', '臺南市'], ['台南市', '臺南市'], ['南市', '臺南市'], ['台南', '臺南市'], ['臺南', '臺南市'],
  ['高雄市', '高雄市'], ['高市', '高雄市'], ['高雄', '高雄市'],
  ['基隆市', '基隆市'], ['基隆', '基隆市'],
  ['新竹市', '新竹市'], ['竹市', '新竹市'], ['新竹縣', '新竹縣'], ['新竹', '新竹市'],
  ['嘉義市', '嘉義市'], ['嘉義縣', '嘉義縣'], ['嘉義', '嘉義市'],
  ['苗栗縣', '苗栗縣'], ['苗栗', '苗栗縣'],
  ['彰化縣', '彰化縣'], ['彰化', '彰化縣'],
  ['南投縣', '南投縣'], ['南投', '南投縣'],
  ['雲林縣', '雲林縣'], ['雲林', '雲林縣'],
  ['屏東縣', '屏東縣'], ['屏東', '屏東縣'],
  ['宜蘭縣', '宜蘭縣'], ['宜蘭', '宜蘭縣'],
  ['花蓮縣', '花蓮縣'], ['花蓮', '花蓮縣'],
  ['臺東縣', '臺東縣'], ['台東縣', '臺東縣'], ['台東', '臺東縣'], ['臺東', '臺東縣'],
  ['澎湖縣', '澎湖縣'], ['澎湖', '澎湖縣'],
  ['金門縣', '金門縣'], ['金門', '金門縣']
];

const DISTRICT_CENTERS = {
  // 雙北
  中正區: [25.0324, 121.5199, '臺北市'], 大同區: [25.0635, 121.5133, '臺北市'],
  中山區: [25.0644, 121.5335, '臺北市'], 松山區: [25.0500, 121.5578, '臺北市'],
  大安區: [25.0263, 121.5435, '臺北市'], 萬華區: [25.0342, 121.4995, '臺北市'],
  信義區: [25.0306, 121.5719, '臺北市'], 士林區: [25.0928, 121.5246, '臺北市'],
  北投區: [25.1324, 121.4986, '臺北市'], 內湖區: [25.0830, 121.5887, '臺北市'],
  南港區: [25.0547, 121.6069, '臺北市'], 文山區: [24.9890, 121.5705, '臺北市'],
  板橋區: [25.0120, 121.4657, '新北市'], 三重區: [25.0628, 121.4871, '新北市'],
  中和區: [24.9909, 121.4937, '新北市'], 永和區: [25.0080, 121.5162, '新北市'],
  新莊區: [25.0358, 121.4368, '新北市'], 新店區: [24.9675, 121.5417, '新北市'],
  蘆洲區: [25.0849, 121.4737, '新北市'], 汐止區: [25.0672, 121.6424, '新北市'],
  土城區: [24.9722, 121.4434, '新北市'], 樹林區: [24.9909, 121.4205, '新北市'],
  淡水區: [25.1695, 121.4408, '新北市'], 五股區: [25.0846, 121.4381, '新北市'],
  林口區: [25.0775, 121.3916, '新北市'],
  // 桃園新竹
  桃園區: [24.9936, 121.3010, '桃園市'], 中壢區: [24.9537, 121.2258, '桃園市'],
  蘆竹區: [25.0457, 121.2928, '桃園市'], 八德區: [24.9286, 121.2846, '桃園市'],
  大園區: [25.0638, 121.2016, '桃園市'], 龍潭區: [24.8639, 121.2133, '桃園市'],
  平鎮區: [24.9457, 121.2185, '桃園市'], 龜山區: [24.9926, 121.3378, '桃園市'],
  竹北市: [24.8397, 121.0079, '新竹縣'],
  // 台中彰化雲林
  西屯區: [24.1649, 120.6400, '臺中市'], 北屯區: [24.1823, 120.6865, '臺中市'],
  南屯區: [24.1386, 120.6423, '臺中市'], 西區: [24.1422, 120.6660, '臺中市'],
  北區: [24.1578, 120.6815, '臺中市'], 中區: [24.1436, 120.6795, '臺中市'],
  大里區: [24.0994, 120.6775, '臺中市'], 太平區: [24.1264, 120.7185, '臺中市'],
  豐原區: [24.2521, 120.7224, '臺中市'], 霧峰區: [24.0616, 120.7003, '臺中市'],
  彰化市: [24.0753, 120.5446, '彰化縣'], 員林市: [23.9588, 120.5736, '彰化縣'],
  斗六市: [23.7092, 120.5431, '雲林縣'],
  // 台南高雄
  中西區: [22.9922, 120.2045, '臺南市'], 東區: [22.9803, 120.2248, '臺南市'],
  永康區: [23.0263, 120.2569, '臺南市'], 安平區: [22.9985, 120.1646, '臺南市'],
  安南區: [23.0472, 120.1846, '臺南市'],
  鹽埕區: [22.6242, 120.2842, '高雄市'], 鳳山區: [22.6273, 120.3574, '高雄市'],
  左營區: [22.6873, 120.2943, '高雄市'], 三民區: [22.6476, 120.3119, '高雄市'],
  苓雅區: [22.6271, 120.3125, '高雄市'], 前鎮區: [22.5880, 120.3156, '高雄市'],
  鼓山區: [22.6502, 120.2742, '高雄市'], 鳥松區: [22.6625, 120.3728, '高雄市'],
  楠梓區: [22.7285, 120.3065, '高雄市'],
  // 東部
  宜蘭市: [24.7570, 121.7530, '宜蘭縣'], 羅東鎮: [24.6770, 121.7669, '宜蘭縣'],
  花蓮市: [23.9871, 121.6015, '花蓮縣'], 吉安鄉: [23.9722, 121.5612, '花蓮縣'],
  臺東市: [22.7583, 121.1444, '臺東縣']
};

const COUNTY_FALLBACK = {
  臺北市: [25.0478, 121.5319], 新北市: [25.0120, 121.4657], 桃園市: [24.9936, 121.3010],
  臺中市: [24.1477, 120.6736], 臺南市: [22.9997, 120.2270], 高雄市: [22.6273, 120.3014],
  基隆市: [25.1276, 121.7392], 新竹市: [24.8066, 120.9686], 新竹縣: [24.8397, 121.0079],
  苗栗縣: [24.5602, 120.8214], 彰化縣: [24.0753, 120.5446], 南投縣: [23.9157, 120.6869],
  雲林縣: [23.7092, 120.5431], 嘉義市: [23.4801, 120.4491], 嘉義縣: [23.4589, 120.2929],
  屏東縣: [22.6762, 120.4929], 宜蘭縣: [24.7570, 121.7530], 花蓮縣: [23.9871, 121.6015],
  臺東縣: [22.7583, 121.1444], 澎湖縣: [23.5711, 119.5793], 金門縣: [24.4493, 118.3767]
};

/**
 * Parse a Taiwan news headline or snippet into structured location & incident metadata.
 */
export function parseTaiwanNewsLocation(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return null;

  // 1. Detect County & remove county alias from remainder
  let county = '';
  let rest = text;
  for (const [alias, canonical] of COUNTY_ALIASES) {
    if (text.includes(alias)) {
      county = canonical;
      rest = text.replace(alias, ' ');
      break;
    }
  }

  // 2. Detect District (exact dictionary first, then clean regex)
  let district = '';
  for (const [distName, info] of Object.entries(DISTRICT_CENTERS)) {
    const short = distName.replace(/[區鄉鎮市]$/, '');
    if (rest.includes(distName) || (short.length >= 2 && rest.includes(short) && (!county || info[2] === county))) {
      district = distName;
      if (!county) county = info[2];
      rest = rest.replace(distName, ' ').replace(short, ' ');
      break;
    }
  }
  if (!district) {
    const distMatch = rest.match(/(?:彰化市|員林市|斗六市|竹北市|頭份市|苗栗市|南投市|屏東市|宜蘭市|花蓮市|臺東市|台東市|[\u4e00-\u9fa5]{1,2}[區鄉鎮])/);
    if (distMatch) {
      district = distMatch[0];
      rest = rest.replace(district, ' ');
    }
  }

  // 3. Detect Street / Road / Section from cleaned remainder
  let street = '';
  const streetRegex = /([^\s區鄉鎮市縣，。、「」『』（）()／/:：]{2,6}(?:大道|路|街)(?:[一二三四五六七八九十\d]+段)?(?:[\d一二三四五六七八九十]+巷)?)/;
  const streetMatch = rest.match(streetRegex);
  if (streetMatch) {
    street = streetMatch[1].trim();
  }

  // 4. Detect Category & Severity
  let category = '新聞路段警戒';
  let severity = 3;
  if (/火警|大火|縱火|惡火|起火|火窟|爆炸/.test(text)) {
    category = '重大火災';
    severity = /死|亡|喪命|罹難|OHCA/.test(text) ? 4 : 3;
  } else if (/命案|陳屍|殺|雙亡|屍|兇殺/.test(text)) {
    category = '命案／陳屍';
    severity = 4;
  } else if (/墜樓|墜落|墮樓/.test(text)) {
    category = '墜樓／其他';
    severity = 3;
  } else if (/判決|判賠|求償|民事/.test(text)) {
    category = '民事凶宅求償';
    severity = 3;
  }

  // 5. Fallback coordinates from district/county centroid
  let lat = 25.0478;
  let lng = 121.5319;
  let geocodeSource = 'county-fallback';
  if (district && DISTRICT_CENTERS[district]) {
    lat = DISTRICT_CENTERS[district][0];
    lng = DISTRICT_CENTERS[district][1];
    geocodeSource = 'district-centroid';
  } else if (county && COUNTY_FALLBACK[county]) {
    lat = COUNTY_FALLBACK[county][0];
    lng = COUNTY_FALLBACK[county][1];
    geocodeSource = 'county-centroid';
  }

  return {
    county: county || '臺灣地區',
    district: district || '',
    street: street || '',
    locationLabel: [county, district, street].filter(Boolean).join('') || '新聞定位路段',
    category,
    severity,
    lat,
    lng,
    geocodeSource,
    zoneType: 'street',
    alertRadius: street ? 380 : 650
  };
}

/**
 * Geocode a parsed Taiwan { county, district, street } via OpenStreetMap Nominatim.
 * Falls back gracefully to district/county coordinates if offline or no exact street match.
 */
export async function geocodeTaiwanStreet(parsed) {
  if (!parsed) return parsed;
  const queryParts = [parsed.county, parsed.district, parsed.street].filter(Boolean);
  if (queryParts.length === 0) return parsed;

  const query = queryParts.join(' ');
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=tw&accept-language=zh-TW&q=${encodeURIComponent(query)}`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        const hit = data[0];
        const lat = parseFloat(hit.lat);
        const lng = parseFloat(hit.lon);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          return {
            ...parsed,
            lat,
            lng,
            geocodeSource: 'osm-nominatim',
            resolvedAddress: hit.display_name || query
          };
        }
      }
    }
  } catch {
    // Graceful fallback to district centroid
  }
  return parsed;
}
