import React, { useMemo, useState } from 'react';
import { Download, ExternalLink, MapPin, Search } from 'lucide-react';
import { btnOutlineClass, btnPrimaryClass, btnTealClass, DynamicExtraFieldsList, FieldWrapper, inputClass, SectionCard } from '../components/UIPrimitives';
import { useSecurity } from '../context/SecurityContext';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import { isNativeIos, openIosExternalUrl } from '../native/mortakizNativeBridge';
import { MortakizState } from '../types/mortakiz';
import { getTodayInfo, normalizeArabicSearch } from '../utils/dateAndId';
import { downloadBlob, exportRowsToCsv, parseCoordinates } from '../utils/exporters';

export const MapsView: React.FC<{
  state: MortakizState;
  onUpdateVillageCoords: (villageId: string, coords: string, extraFields?: string[]) => void;
  onOpenVillage: (villageId: string) => void;
  showToast: (msg: string) => void;
}> = ({ state, onUpdateVillageCoords, onOpenVillage, showToast }) => {
  const isOnline = useOnlineStatus();
  const { requestOwnerPermission } = useSecurity();
  const [selectedId, setSelectedId] = useState(state.villages[0]?.id || '');
  const [coordsInput, setCoordsInput] = useState(() => state.villages[0]?.coords || '');
  const [extraFields, setExtraFields] = useState<string[]>(() => state.villages[0]?.extraFields || []);
  const [pointsQuery, setPointsQuery] = useState('');

  const points = useMemo(() => {
    const out: Array<{ kind: string; id: string; villageId: string; name: string; village: string; coords: string; valid: { lat: number; lng: number } | null }> = [];
    state.villages.filter((v) => !v.archived).forEach((v) => {
      out.push({ kind: 'قرية', id: v.id, villageId: v.id, name: v.name, village: v.name, coords: v.coords, valid: parseCoordinates(v.coords) });
    });
    state.schools.filter((s) => !s.archived && s.coords).forEach((s) => {
      out.push({ kind: 'مدرسة', id: s.id, villageId: s.villageId || '', name: s.name, village: s.village, coords: s.coords, valid: parseCoordinates(s.coords) });
    });
    state.mosques.filter((m) => !m.archived && m.coords).forEach((m) => {
      out.push({ kind: 'مسجد', id: m.id, villageId: m.villageId || '', name: m.name, village: m.village, coords: m.coords, valid: parseCoordinates(m.coords) });
    });
    state.facilities.filter((f) => !f.archived && f.coords).forEach((f) => {
      out.push({ kind: 'مرفق', id: f.id, villageId: f.villageId || '', name: f.name, village: f.village, coords: f.coords, valid: parseCoordinates(f.coords) });
    });
    return out;
  }, [state]);

  const filteredPoints = useMemo(() => {
    const q = normalizeArabicSearch(pointsQuery);
    if (!q) return points;
    return points.filter((p) =>
      normalizeArabicSearch(`${p.kind} ${p.name} ${p.village} ${p.coords}`).includes(q)
    );
  }, [points, pointsQuery]);

  const selectedVillage = state.villages.find((v) => v.id === selectedId);
  const parsedSelected = selectedVillage ? parseCoordinates(selectedVillage.coords) : null;

  const exportGeoJson = () => {
    requestOwnerPermission('تصدير ملف الإحداثيات GeoJSON', () => {
      const features = points
        .filter((p) => p.valid !== null)
        .map((p) => ({
          type: 'Feature',
          properties: { kind: p.kind, name: p.name, village: p.village },
          geometry: { type: 'Point', coordinates: [p.valid!.lng, p.valid!.lat] },
        }));
      downloadBlob(JSON.stringify({ type: 'FeatureCollection', features }, null, 2), `إحداثيات_العزلة_${getTodayInfo().iso}.geojson`, 'application/geo+json');
      showToast('تم تصدير ملف الإحداثيات (GeoJSON)');
    });
  };

  return (
    <div className="space-y-5">
      <SectionCard
        title="الخرائط والمواقع والإحداثيات"
        subtitle="فهرس محلي للمواقع والإحداثيات يعمل دون اتصال، مع إمكانية التصدير وفتح الخريطة عند توفر الإنترنت"
        actions={
          <>
            <button
              type="button"
              onClick={() =>
                requestOwnerPermission('تصدير فهرس الإحداثيات CSV', () => {
                  exportRowsToCsv(
                    ['النوع', 'الموقع', 'القرية', 'الإحداثيات'],
                    points.map((p) => [p.kind, p.name, p.village, p.coords]),
                    `فهرس_الإحداثيات_${getTodayInfo().iso}.csv`
                  );
                  showToast('تم تصدير الإحداثيات بصيغة CSV');
                })
              }
              className={btnOutlineClass}
            >
              <Download className="h-4 w-4" />
              <span>تصدير CSV</span>
            </button>
            <button type="button" onClick={exportGeoJson} className={btnTealClass}>
              <Download className="h-4 w-4" />
              <span>تصدير GeoJSON</span>
            </button>
          </>
        }
      >
        <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
          {isOnline ? (
            <p>
              <strong>حالة الخرائط:</strong> الاتصال متاح — يمكنك عرض موقع القرية المحددة عبر OpenStreetMap أو نسخ إحداثياتها، بينما يبقى الفهرس المحلي محفوظاً بالكامل دون اتصال.
            </p>
          ) : (
            <p>
              <strong>حالة عدم الاتصال:</strong> لا تتوفر خرائط بلا اتصال (Offline Tiles) في المتصفح دون تنزيل حزم خرائط مرخصة. يعرض النظام الفهرس المحلي الكامل للإحداثيات والروابط بالقرى والمرافق بدقة.
            </p>
          )}
        </div>

        {/* Interactive Village Coords Selector & Updater */}
        <div className="mb-5 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
            <FieldWrapper label="اختر قرية لتحديث أو عرض إحداثياتها">
              <select
                value={selectedId}
                onChange={(e) => {
                  setSelectedId(e.target.value);
                  const v = state.villages.find((x) => x.id === e.target.value);
                  setCoordsInput(v?.coords || '');
                  setExtraFields(v?.extraFields || []);
                }}
                className={inputClass}
              >
                {state.villages.filter((v) => !v.archived).map((v) => (
                  <option key={v.id} value={v.id}>{v.name} ({v.coords || 'بدون إحداثيات'})</option>
                ))}
              </select>
            </FieldWrapper>
            <div className="flex flex-wrap gap-2">
              <input
                dir="ltr"
                value={coordsInput}
                onChange={(e) => setCoordsInput(e.target.value)}
                placeholder="14.072, 44.465"
                className={`${inputClass} flex-1`}
              />
              <button
                type="button"
                onClick={() => {
                  if (!selectedVillage) return;
                  const trimmed = coordsInput.trim();
                  if (trimmed && !parseCoordinates(trimmed)) {
                    showToast('صيغة الإحداثيات غير صالحة. المثال الصحيح: 14.072, 44.465');
                    return;
                  }
                  const cleanedExtra = extraFields.map((s) => s.trim()).filter(Boolean);
                  onUpdateVillageCoords(selectedVillage.id, trimmed, cleanedExtra);
                  setCoordsInput(trimmed);
                  setExtraFields(cleanedExtra);
                  showToast(trimmed ? 'تم التحقق من الإحداثيات وتحديثها' : 'تم مسح إحداثيات القرية');
                }}
                className={btnPrimaryClass}
              >
                حفظ الإحداثيات
              </button>
              <button
                type="button"
                onClick={() => setExtraFields((prev) => [...prev, ''])}
                className={btnOutlineClass}
              >
                + إضافة حقل
              </button>
            </div>
            <DynamicExtraFieldsList values={extraFields} onChange={setExtraFields} />
            {selectedVillage && (
              <div className="flex flex-wrap gap-2 pt-1">
                <button type="button" onClick={() => onOpenVillage(selectedVillage.id)} className={btnOutlineClass}>
                  <MapPin className="h-4 w-4" />
                  <span>فتح بطاقة القرية</span>
                </button>
                {isOnline && parsedSelected && (
                  <a
                    href={`https://www.openstreetmap.org/?mlat=${parsedSelected.lat}&mlon=${parsedSelected.lng}#map=15/${parsedSelected.lat}/${parsedSelected.lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => {
                      if (isNativeIos()) {
                        e.preventDefault();
                        openIosExternalUrl(
                          `https://www.openstreetmap.org/?mlat=${parsedSelected.lat}&mlon=${parsedSelected.lng}#map=15/${parsedSelected.lat}/${parsedSelected.lng}`
                        );
                      }
                    }}
                    className={btnTealClass}
                  >
                    <ExternalLink className="h-4 w-4" />
                    <span>فتح في OpenStreetMap</span>
                  </a>
                )}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
            <h4 className="mb-2 text-xs font-bold text-[#0F2537] dark:text-white">
              {isOnline && parsedSelected ? `معاينة خريطة OpenStreetMap — ${selectedVillage?.name}` : 'دليل المواقع المحلي (يعمل دون اتصال)'}
            </h4>
            {isOnline && parsedSelected ? (
              <iframe
                title="معاينة الموقع"
                referrerPolicy="no-referrer"
                loading="lazy"
                className="h-56 w-full rounded-xl border border-slate-200"
                src={`https://www.openstreetmap.org/export/embed.html?bbox=${parsedSelected.lng - 0.02}%2C${parsedSelected.lat - 0.02}%2C${parsedSelected.lng + 0.02}%2C${parsedSelected.lat + 0.02}&layer=mapnik&marker=${parsedSelected.lat}%2C${parsedSelected.lng}`}
              />
            ) : (
              <div className="flex h-56 flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-300">
                <MapPin className="mb-2 h-6 w-6 text-teal-600" />
                <p>الخريطة التفاعلية الخارجية تتطلب اتصالاً بالإنترنت.</p>
                <p className="mt-1">جميع الإحداثيات ({points.length} موقع) محفوظة ومتاحة أدناه للبحث والتصدير دون اتصال.</p>
              </div>
            )}
          </div>
        </div>

        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={pointsQuery}
              onChange={(e) => setPointsQuery(e.target.value)}
              placeholder="بحث في فهرس المواقع والإحداثيات..."
              className={`${inputClass} pr-9`}
            />
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            عرض {filteredPoints.length} من {points.length} موقع
          </span>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
          <table className="w-full text-right text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800">
              <tr>
                <th className="px-3 py-2.5">النوع</th>
                <th className="px-3 py-2.5">الموقع</th>
                <th className="px-3 py-2.5">القرية المرتبطة</th>
                <th className="px-3 py-2.5">الإحداثيات</th>
                <th className="px-3 py-2.5">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredPoints.map((p) => (
                <tr key={`${p.kind}-${p.id}`}>
                  <td className="px-3 py-2.5">{p.kind}</td>
                  <td className="px-3 py-2.5 font-semibold">{p.name}</td>
                  <td className="px-3 py-2.5">{p.village}</td>
                  <td className="px-3 py-2.5 font-mono" dir="ltr">{p.coords || '-'}</td>
                  <td className="px-3 py-2.5">
                    {p.villageId && (
                      <button type="button" onClick={() => onOpenVillage(p.villageId)} className="font-semibold text-teal-700 hover:underline dark:text-teal-400">
                        فتح القرية
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </div>
  );
};
