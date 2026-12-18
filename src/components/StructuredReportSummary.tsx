import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Copy, Download, FileText, Image as ImageIcon, Printer } from 'lucide-react';
import { useSecurity } from '../context/SecurityContext';
import { MortakizState, StructuredReport, UzlahExecutiveBrief } from '../types/mortakiz';
import { BISMILLAH, formatNum } from '../utils/dateAndId';
import {
  downloadPrintableHtml,
  escapeHtml,
  exportReportToWord,
  triggerWindowPrintSafely,
} from '../utils/exporters';
import { computeUzlahExecutiveBrief, evaluateStructuredReportQuality } from '../utils/smartReportMemory';
import { btnOutlineClass, btnPrimaryClass, btnTealClass } from './UIPrimitives';

export type StructuredReportViewData = Omit<
  StructuredReport,
  'id' | 'createdAt' | 'updatedAt' | 'archived'
> & {
  id?: string;
  createdAt?: string;
};

export function formatStructuredReportPlainText(
  rep: StructuredReportViewData,
  brief?: UzlahExecutiveBrief | null
): string {
  const lines: string[] = [
    `*${BISMILLAH}*`,
    `*تقرير ${rep.reportType} — ${rep.uzlah}*`,
    `📅 التاريخ: ${rep.dayName} ${rep.hijri ? `${rep.hijri} | ` : ''}${rep.reportDate}`,
    `📍 القرية الرئيسية: ${rep.villageName}`,
    `✍️ معد التقرير: ${rep.reporterName}`,
    `────────────────────`,
  ];

  if (brief) {
    lines.push(
      `*الملخص التنفيذي للعزلة (${brief.uzlah}):* التغطية ${brief.coveredVillagesCount}/${brief.totalVillages} قرى (${brief.coveragePct}%) · مهام مفتوحة: ${brief.openTasksCount} (متأخرة: ${brief.overdueTasksCount}) · بلاغات مفتوحة: ${brief.openIssuesInUzlah.length}`
    );
    if (brief.uncoveredVillageNames.length > 0) {
      lines.push(`  • قرى لم تُغطَّ في هذا التقرير: ${brief.uncoveredVillageNames.slice(0, 6).join('، ')}`);
    }
    if (brief.urgentNeeds.length > 0) {
      lines.push(`  • احتياجات عاجلة مرصودة: ${brief.urgentNeeds.slice(0, 4).join(' | ')}`);
    }
    lines.push(`────────────────────`);
  }

  lines.push(`*1) الوقفات:* ${rep.standsEnabled ? `${rep.stands.length} وقفة` : 'لا توجد'}`);
  rep.stands.forEach((s, idx) => {
    lines.push(
      `  ${idx + 1}. ${s.title} (${s.locationType}: ${s.locationName}) — الحاضرون: ${s.attendeesCount} — القائم: ${s.leaderName}${s.summary ? ` — ${s.summary}` : ''}`
    );
  });

  const activeSchools = rep.schoolReports.filter((s) => s.didBroadcast || s.didStand || s.hasOtherActivities);
  lines.push(`*2) المدارس:* نشطة في هذا التقرير (${activeSchools.length} من ${rep.schoolReports.length})`);
  activeSchools.forEach((s) => {
    lines.push(`  • ${s.schoolName} (${s.villageName}):`);
    if (s.didBroadcast) {
      lines.push(`    - إذاعة: ${s.broadcastTitle} | الطلاب: ${s.broadcastAttendees} | القائم: ${s.broadcastLeader}`);
    }
    if (s.didStand) {
      s.stands.forEach((st, i) =>
        lines.push(`    - وقفة ${i + 1}: ${st.title} | الحضور: ${st.attendeesCount} | القائم: ${st.leaderName}`)
      );
    }
    if (s.hasOtherActivities) {
      s.otherActivities.forEach((a) =>
        lines.push(`    - نشاط: ${a.title} | المشاركون: ${a.count} | القائم: ${a.leaderName}`)
      );
    }
  });

  const activeMosques = rep.mosqueReports.filter(
    (m) => m.hasKhatira || m.hasQuranCircle || m.didOfficialKhutbah || m.didPostFridayStand
  );
  lines.push(`*3) الجوامع والمساجد:* نشطة في هذا التقرير (${activeMosques.length} من ${rep.mosqueReports.length})`);
  activeMosques.forEach((m) => {
    lines.push(`  • ${m.mosqueName} (${m.villageName}):`);
    if (m.hasKhatira) {
      lines.push(`    - خاطرة: ${m.khatiraTitle} | الحضور: ${m.khatiraAttendees} | القائم: ${m.khatiraLeader}`);
    }
    if (m.hasQuranCircle) {
      lines.push(`    - حلقات قرآن (${m.circles.length}):`);
      m.circles.forEach((c, idx) =>
        lines.push(`      (${idx + 1}) المعلم: ${c.teacherName} | الطلاب: ${c.studentsCount} | المستوى: ${c.levelAndNotes}`)
      );
    }
    if (m.didOfficialKhutbah) {
      lines.push(`    - خطبة الجمعة: ${m.khutbahTitle} | الخطيب: ${m.khatibName} | الحضور: ${m.khutbahAttendees}`);
    }
    if (m.didPostFridayStand) {
      lines.push(`    - وقفة بعد الجمعة: ${m.postStandTitle} | الحضور: ${m.postStandAttendees} | القائم: ${m.postStandLeader}`);
    }
  });

  const visitedVillages = rep.villageVisits.filter((v) => v.visited);
  lines.push(`*4) زيارات القرى:* ${visitedVillages.length} قرية مُزارة`);
  visitedVillages.forEach((v) => {
    lines.push(
      `  • ${v.villageName} (${v.visitDate}): الأعمال: ${v.works} | المقابلات: ${v.metPeople || '-'} | الاحتياجات: ${v.needs || '-'}`
    );
  });

  lines.push(`*5) الاجتماعات:* ${rep.meetingsEnabled ? `${rep.meetings.length} اجتماع` : 'لا توجد'}`);
  rep.meetings.forEach((m, idx) => {
    lines.push(`  ${idx + 1}. ${m.agenda} (${m.place} - ${m.date}) | الحضور: ${m.attendeesCount} | القرارات: ${m.decisions}`);
  });

  lines.push(`*6) الدورات:* ${rep.coursesEnabled ? `${rep.courses.length} دورة` : 'لا توجد'}`);
  rep.courses.forEach((c, idx) => {
    lines.push(`  ${idx + 1}. ${c.title} (${c.locationType}: ${c.locationName}) | المتدربون: ${c.traineesCount} | المدرب: ${c.trainerName}`);
  });

  const conductedTopics = rep.extraModules.filter((em) => em.didConduct && em.entries.length > 0);
  if (conductedTopics.length > 0) {
    lines.push(`*7) أقسام ومواضيع إضافية:*`);
    conductedTopics.forEach((em) => {
      lines.push(`  • ${em.moduleLabel} (${em.entries.length}):`);
      em.entries.forEach((e) =>
        lines.push(`    - ${e.targetName} (${e.where}) | كيف: ${e.how} | القائم: ${e.leader}`)
      );
    });
  }

  if (rep.summaryNotes) {
    lines.push(`────────────────────`);
    lines.push(`📝 ملاحظات ختامية: ${rep.summaryNotes}`);
  }
  return lines.join('\n');
}

export function buildStructuredReportWordHtml(
  rep: StructuredReportViewData,
  brief?: UzlahExecutiveBrief | null,
  qualityScorePct?: number
): string {
  const esc = escapeHtml;
  const activeSchools = rep.schoolReports.filter((s) => s.didBroadcast || s.didStand || s.hasOtherActivities);
  const activeMosques = rep.mosqueReports.filter(
    (m) => m.hasKhatira || m.hasQuranCircle || m.didOfficialKhutbah || m.didPostFridayStand
  );
  const visitedVillages = rep.villageVisits.filter((v) => v.visited);
  const extraTopics = rep.extraModules.filter((em) => em.didConduct && em.entries.length > 0);

  return `
    <table>
      <tr><th>نوع التقرير</th><td>${esc(rep.reportType)}</td><th>تاريخ التقرير</th><td>${esc(rep.dayName)} ${esc(rep.reportDate)} (${esc(rep.hijri)})</td></tr>
      <tr><th>العزلة / القرية</th><td>${esc(rep.uzlah)} — ${esc(rep.villageName)}</td><th>معد التقرير</th><td>${esc(rep.reporterName)}${qualityScorePct !== undefined ? ` · مؤشر الاكتمال: ${qualityScorePct}%` : ''}</td></tr>
    </table>

    ${
      brief
        ? `<h3>الملخص التنفيذي السريع للعزلة (${esc(brief.uzlah)})</h3>
           <table>
             <tr>
               <th>قرى العزلة المغطاة</th><td>${brief.coveredVillagesCount} من ${brief.totalVillages} (${brief.coveragePct}%)</td>
               <th>المهام المفتوحة / المتأخرة</th><td>${brief.openTasksCount} مفتوحة (${brief.overdueTasksCount} متأخرة)</td>
             </tr>
             <tr>
               <th>قرى غير مغطاة</th><td>${brief.uncoveredVillageNames.length ? esc(brief.uncoveredVillageNames.join('، ')) : 'تغطية مكتملة'}</td>
               <th>الاحتياجات والبلاغات العاجلة</th><td>${brief.openIssuesInUzlah.length} مفتوحة${brief.urgentNeeds.length ? ` — ${esc(brief.urgentNeeds.slice(0, 3).join(' | '))}` : ''}</td>
             </tr>
           </table>`
        : ''
    }

    <h3>أولاً: الوقفات (${rep.stands.length})</h3>
    ${
      rep.stands.length === 0
        ? '<p>لم تُسجل وقفات.</p>'
        : `<table><thead><tr><th>العنوان</th><th>المكان</th><th>الوصف</th><th>الحاضرون</th><th>القائم</th><th>ملاحظات</th></tr></thead><tbody>${rep.stands
            .map(
              (s) =>
                `<tr><td>${esc(s.title)}</td><td>${esc(s.locationType)}: ${esc(s.locationName)}</td><td>${esc(s.summary)}</td><td>${esc(s.attendeesCount)}</td><td>${esc(s.leaderName)}</td><td>${esc(s.notes)}</td></tr>`
            )
            .join('')}</tbody></table>`
    }

    <h3>ثانياً: المدارس (${activeSchools.length} مدرسة نشطة من ${rep.schoolReports.length})</h3>
    ${
      activeSchools.length === 0
        ? '<p>لم تُسجل أنشطة مدرسية في هذا التقرير.</p>'
        : `<table><thead><tr><th>المدرسة</th><th>الإذاعة المدرسية</th><th>الوقفات</th><th>الأنشطة الأخرى</th></tr></thead><tbody>${activeSchools
            .map(
              (s) =>
                `<tr><td>${esc(s.schoolName)} (${esc(s.villageName)})</td><td>${
                  s.didBroadcast
                    ? `${esc(s.broadcastTitle)} · الطلاب: ${esc(s.broadcastAttendees)} · القائم: ${esc(s.broadcastLeader)} · ${esc(s.broadcastNotes)}`
                    : 'لا'
                }</td><td>${
                  s.didStand
                    ? s.stands.map((st) => `${esc(st.title)} (${esc(st.attendeesCount)} - ${esc(st.leaderName)})`).join('؛ ')
                    : 'لا'
                }</td><td>${
                  s.hasOtherActivities
                    ? s.otherActivities.map((a) => `${esc(a.title)} (${esc(a.count)} - ${esc(a.leaderName)})`).join('؛ ')
                    : 'لا'
                }</td></tr>`
            )
            .join('')}</tbody></table>`
    }

    <h3>ثالثاً: الجوامع والمساجد (${activeMosques.length} جامع نشط من ${rep.mosqueReports.length})</h3>
    ${
      activeMosques.length === 0
        ? '<p>لم تُسجل أنشطة مساجد في هذا التقرير.</p>'
        : `<table><thead><tr><th>الجامع</th><th>الخاطرة</th><th>حلقات القرآن</th><th>الجمعة والوقفة</th></tr></thead><tbody>${activeMosques
            .map(
              (m) =>
                `<tr><td>${esc(m.mosqueName)} (${esc(m.villageName)})</td><td>${
                  m.hasKhatira ? `${esc(m.khatiraTitle)} (${esc(m.khatiraAttendees)} - ${esc(m.khatiraLeader)})` : 'لا'
                }</td><td>${
                  m.hasQuranCircle
                    ? m.circles.map((c, i) => `حلقة ${i + 1}: ${esc(c.teacherName)} (${esc(c.studentsCount)} طالب) - ${esc(c.levelAndNotes)}`).join('<br/>')
                    : 'لا'
                }</td><td>${
                  m.didOfficialKhutbah ? `الخطبة: ${esc(m.khutbahTitle)} (${esc(m.khatibName)} - ${esc(m.khutbahAttendees)})` : 'بدون خطبة'
                }${m.didPostFridayStand ? `<br/>وقفة بعد الجمعة: ${esc(m.postStandTitle)} (${esc(m.postStandAttendees)} - ${esc(m.postStandLeader)})` : ''}</td></tr>`
            )
            .join('')}</tbody></table>`
    }

    <h3>رابعاً: زيارات القرى (${visitedVillages.length} قرية)</h3>
    ${
      visitedVillages.length === 0
        ? '<p>لم تُسجل زيارات قرى.</p>'
        : `<table><thead><tr><th>القرية</th><th>التاريخ</th><th>الأعمال المنفذة</th><th>من قوبِل</th><th>الاحتياجات والملاحظات</th></tr></thead><tbody>${visitedVillages
            .map(
              (v) =>
                `<tr><td>${esc(v.villageName)}</td><td>${esc(v.visitDate)}</td><td>${esc(v.works)}</td><td>${esc(v.metPeople)}</td><td>${esc(v.needs)} ${v.notes ? `— ${esc(v.notes)}` : ''}</td></tr>`
            )
            .join('')}</tbody></table>`
    }

    <h3>خامساً: الاجتماعات (${rep.meetings.length}) والدورات (${rep.courses.length})</h3>
    ${
      rep.meetings.length > 0
        ? `<table><thead><tr><th>التاريخ والمكان</th><th>الحاضرون</th><th>محور الاجتماع</th><th>القرارات</th><th>المنظم</th></tr></thead><tbody>${rep.meetings
            .map(
              (m) =>
                `<tr><td>${esc(m.date)} · ${esc(m.place)}</td><td>${esc(m.attendees)} (${esc(m.attendeesCount)})</td><td>${esc(m.agenda)}</td><td>${esc(m.decisions)}</td><td>${esc(m.organizer)}</td></tr>`
            )
            .join('')}</tbody></table>`
        : '<p>لا توجد اجتماعات مسجلة.</p>'
    }
    ${
      rep.courses.length > 0
        ? `<table><thead><tr><th>الدورة</th><th>المكان</th><th>المتدربون</th><th>المدرب</th><th>المدة والملاحظات</th></tr></thead><tbody>${rep.courses
            .map(
              (c) =>
                `<tr><td>${esc(c.title)}</td><td>${esc(c.locationType)}: ${esc(c.locationName)}</td><td>${esc(c.traineesCount)}</td><td>${esc(c.trainerName)}</td><td>${esc(c.duration)} — ${esc(c.notes)}</td></tr>`
            )
            .join('')}</tbody></table>`
        : '<p>لا توجد دورات مسجلة.</p>'
    }

    ${
      extraTopics.length > 0
        ? `<h3>سادساً: باقي الأقسام والمواضيع (${extraTopics.length})</h3>
          <table><thead><tr><th>القسم</th><th>الموضوع / الهدف</th><th>المكان</th><th>التفاصيل والكيفية</th><th>القائم</th></tr></thead><tbody>${extraTopics
            .flatMap((em) =>
              em.entries.map(
                (e) =>
                  `<tr><td>${esc(em.moduleLabel)}</td><td>${esc(e.targetName)}</td><td>${esc(e.where)}</td><td>${esc(e.how)}</td><td>${esc(e.leader)}</td></tr>`
              )
            )
            .join('')}</tbody></table>`
        : ''
    }

    ${rep.summaryNotes ? `<p><strong>ملاحظات عامة:</strong> ${esc(rep.summaryNotes)}</p>` : ''}
  `;
}

export const StructuredReportSummary: React.FC<{
  report: StructuredReportViewData;
  state?: MortakizState;
  systemName?: string;
  onOpenVillage?: (villageId: string) => void;
  onLogExport?: (label: string) => void;
  showToast?: (msg: string) => void;
}> = ({ report, state, systemName, onOpenVillage, onLogExport, showToast }) => {
  const { requestOwnerPermission } = useSecurity();
  const [revealedImages, setRevealedImages] = useState<Record<string, boolean>>({});
  const [printPortalActive, setPrintPortalActive] = useState(false);

  const activeSchools = report.schoolReports.filter(
    (s) => s.didBroadcast || s.didStand || s.hasOtherActivities
  );
  const activeMosques = report.mosqueReports.filter(
    (m) => m.hasKhatira || m.hasQuranCircle || m.didOfficialKhutbah || m.didPostFridayStand
  );
  const visitedVillages = report.villageVisits.filter((v) => v.visited);
  const conductedTopics = report.extraModules.filter((em) => em.didConduct && em.entries.length > 0);

  const brief = useMemo(
    () => (state ? computeUzlahExecutiveBrief(state, report.uzlah, report) : null),
    [state, report]
  );

  const quality = useMemo(
    () => evaluateStructuredReportQuality(report, state),
    [report, state]
  );

  const toggleImg = (key: string) => {
    setRevealedImages((p) => ({ ...p, [key]: !p[key] }));
  };

  const handleDownloadPrintableHtml = () => {
    if (!quality.hasPrintableContent || quality.blockingErrors.length > 0) {
      const firstErr = quality.blockingErrors[0];
      showToast?.(firstErr ? (firstErr.detail || firstErr.label) : 'التقرير فارغ؛ أضف نشاطاً أو بيانات قبل التصدير والطباعة.');
      return;
    }
    requestOwnerPermission(`تصدير صفحة طباعة HTML للتقرير (${report.reportDate})`, () => {
      const title = `تقرير ${report.reportType} — ${report.uzlah}`;
      const sub = `${systemName || 'نظام مرتكز'} · ${report.villageName} · ${report.dayName} ${report.reportDate} · المعد: ${report.reporterName}`;
      downloadPrintableHtml(
        title,
        sub,
        buildStructuredReportWordHtml(report, brief, quality.scorePct),
        `طباعة_تقرير_${report.reportDate}.html`
      );
      onLogExport?.(`تصدير صفحة طباعة HTML تقرير ${report.reportType} (${report.reportDate})`);
      showToast?.('تم تنزيل صفحة طباعة HTML جاهزة (A4 RTL) لطباعتها أو حفظها كـ PDF من أي متصفح');
    });
  };

  const handlePrint = () => {
    if (!quality.hasPrintableContent || quality.blockingErrors.length > 0) {
      const firstErr = quality.blockingErrors[0];
      showToast?.(firstErr ? (firstErr.detail || firstErr.label) : 'لا يمكن طباعة تقرير فارغ؛ يرجى إدخال البيانات الأساسية ونشاط واحد على الأقل.');
      return;
    }
    requestOwnerPermission(`طباعة / تصدير PDF للتقرير الذكي (${report.reportDate})`, () => {
      setPrintPortalActive(true);
      triggerWindowPrintSafely({
        bodyClass: 'printing-mortakiz-portal',
        onCleanup: () => setPrintPortalActive(false),
        onUnsupported: () => {
          showToast?.('المتصفح الحالي قيّد نافذة الطباعة المباشرة؛ تم تنزيل ملف HTML جاهز للطباعة.');
          handleDownloadPrintableHtml();
        },
      });
      onLogExport?.(`طباعة تقرير تفاعلي ${report.reportType} (${report.reportDate})`);
    });
  };

  const handleExportWord = () => {
    if (!quality.hasPrintableContent) {
      showToast?.('لا توجد بيانات كافية في التقرير للتصدير.');
      return;
    }
    requestOwnerPermission(`تصدير Word للتقرير الذكي (${report.reportDate})`, () => {
      const title = `تقرير ${report.reportType} — ${report.uzlah} / ${report.villageName}`;
      const sub = `${systemName || 'نظام مرتكز'} · ${report.uzlah} · ${report.dayName} ${report.reportDate}`;
      exportReportToWord(
        title,
        sub,
        buildStructuredReportWordHtml(report, brief, quality.scorePct),
        `تقرير_ذكي_${report.reportDate}.doc`
      );
      onLogExport?.(`تصدير Word تقرير تفاعلي (${report.reportDate})`);
      showToast?.('تم تصدير ملخص التقرير بصيغة Word');
    });
  };

  const handleCopyText = () => {
    requestOwnerPermission(`نسخ نص التقرير الذكي (${report.reportDate})`, async () => {
      const text = formatStructuredReportPlainText(report, brief);
      try {
        await navigator.clipboard.writeText(text);
        showToast?.('تم نسخ ملخص التقرير المنسّق إلى الحافظة');
      } catch {
        showToast?.('تعذر الوصول للحافظة تلقائياً؛ استخدم تصدير Word أو ملف HTML للطباعة.');
      }
    });
  };

  const renderReportBody = (isPortalPrint: boolean) => (
    <div
      className={
        isPortalPrint
          ? 'space-y-5 bg-white p-4 text-right text-slate-900'
          : 'print-only-area space-y-5 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900'
      }
    >
      {/* Header */}
      <div className="border-b border-slate-200 pb-4 dark:border-slate-700">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-teal-700 dark:text-teal-400">{BISMILLAH}</p>
            <h3 className="mt-1 text-lg font-bold text-[#0F2537] dark:text-white">
              تقرير {report.reportType} متكامل — عزلة {report.uzlah}
            </h3>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
              القرية الرئيسية:{' '}
              {!isPortalPrint && onOpenVillage && report.villageId ? (
                <button
                  type="button"
                  onClick={() => onOpenVillage(report.villageId)}
                  className="font-bold text-teal-700 hover:underline dark:text-teal-400"
                >
                  {report.villageName}
                </button>
              ) : (
                <strong>{report.villageName}</strong>
              )}{' '}
              · معد التقرير: <strong>{report.reporterName}</strong>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800">
              <p className="font-bold text-[#0F2537] dark:text-white">
                {report.dayName} · <span className="font-mono tabular-nums">{report.reportDate}</span>
              </p>
              {report.hijri && <p className="text-slate-500 dark:text-slate-400">{report.hijri}</p>}
              {report.isFriday && (
                <p className="mt-0.5 font-semibold text-teal-700 dark:text-teal-400">يوم الجمعة المباركة</p>
              )}
            </div>
            <div
              className={`rounded-xl border px-3 py-2 text-xs ${
                quality.level === 'ممتاز'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : quality.level === 'جيد'
                  ? 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
                  : 'border-red-200 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200'
              }`}
            >
              <p className="flex items-center gap-1 font-bold">
                {quality.level === 'ممتاز' ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <AlertTriangle className="h-3.5 w-3.5" />
                )}
                <span>اكتمال التقرير: {quality.scorePct}%</span>
              </p>
              <p className="text-[11px] opacity-85">التقييم: {quality.level}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Executive Uzlah Brief */}
      {brief && (
        <section className="print-card-avoid-break rounded-xl border border-teal-200 bg-teal-50/40 p-3.5 dark:border-teal-800 dark:bg-teal-950/20">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-[#0F2537] dark:text-white">
              الملخص التنفيذي السريع للعزلة — {brief.uzlah}
            </h4>
            <span className="font-mono text-[11px] font-bold text-teal-800 dark:text-teal-300">
              التغطية: {brief.coveredVillagesCount}/{brief.totalVillages} قرية ({brief.coveragePct}%)
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-3">
            <div className="rounded-lg border border-teal-200/80 bg-white/80 p-2.5 dark:border-teal-900 dark:bg-slate-900/60">
              <p className="font-bold text-[#0F2537] dark:text-white">القرى غير المغطاة ({brief.uncoveredVillageNames.length})</p>
              <p className="mt-1 text-slate-600 dark:text-slate-300">
                {brief.uncoveredVillageNames.length === 0
                  ? 'تمت تغطية جميع قرى العزلة المسجلة.'
                  : brief.uncoveredVillageNames.slice(0, 6).join('، ') + (brief.uncoveredVillageNames.length > 6 ? '...' : '')}
              </p>
            </div>
            <div className="rounded-lg border border-amber-200/80 bg-white/80 p-2.5 dark:border-amber-900 dark:bg-slate-900/60">
              <p className="font-bold text-amber-800 dark:text-amber-300">
                الاحتياجات والتحديات العاجلة ({brief.openIssuesInUzlah.length + brief.urgentNeeds.length})
              </p>
              <p className="mt-1 text-slate-600 dark:text-slate-300">
                {brief.urgentNeeds.length > 0
                  ? brief.urgentNeeds.slice(0, 2).join(' | ')
                  : brief.openIssuesInUzlah.length > 0
                  ? `يوجد ${brief.openIssuesInUzlah.length} بلاغاً/طلباً قيد المتابعة في العزلة.`
                  : 'لا توجد احتياجات أو بلاغات متراكمة حالياً.'}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white/80 p-2.5 dark:border-slate-700 dark:bg-slate-900/60">
              <p className="font-bold text-[#0F2537] dark:text-white">المهام المفتوحة والمتأخرة بالعزلة</p>
              <p className="mt-1 text-slate-600 dark:text-slate-300">
                مفتوحة: <strong className="font-mono">{formatNum(brief.openTasksCount)}</strong> · متأخرة:{' '}
                <strong className="font-mono text-red-700 dark:text-red-400">{formatNum(brief.overdueTasksCount)}</strong>
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Summary KPI Strip */}
      <div className="print-card-avoid-break grid grid-cols-2 gap-2.5 sm:grid-cols-6">
        <div className="rounded-xl border border-slate-200 p-2.5 text-center dark:border-slate-700">
          <p className="text-[11px] text-slate-500">الوقفات</p>
          <p className="font-mono text-base font-bold tabular-nums text-[#0F2537] dark:text-white">
            {formatNum(report.stands.length)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 p-2.5 text-center dark:border-slate-700">
          <p className="text-[11px] text-slate-500">المدارس النشطة</p>
          <p className="font-mono text-base font-bold tabular-nums text-[#0F2537] dark:text-white">
            {formatNum(activeSchools.length)}/{formatNum(report.schoolReports.length)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 p-2.5 text-center dark:border-slate-700">
          <p className="text-[11px] text-slate-500">الجوامع النشطة</p>
          <p className="font-mono text-base font-bold tabular-nums text-[#0F2537] dark:text-white">
            {formatNum(activeMosques.length)}/{formatNum(report.mosqueReports.length)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 p-2.5 text-center dark:border-slate-700">
          <p className="text-[11px] text-slate-500">القرى المُزارة</p>
          <p className="font-mono text-base font-bold tabular-nums text-teal-700 dark:text-teal-400">
            {formatNum(visitedVillages.length)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 p-2.5 text-center dark:border-slate-700">
          <p className="text-[11px] text-slate-500">الاجتماعات</p>
          <p className="font-mono text-base font-bold tabular-nums text-[#0F2537] dark:text-white">
            {formatNum(report.meetings.length)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 p-2.5 text-center dark:border-slate-700">
          <p className="text-[11px] text-slate-500">الدورات</p>
          <p className="font-mono text-base font-bold tabular-nums text-[#0F2537] dark:text-white">
            {formatNum(report.courses.length)}
          </p>
        </div>
      </div>

      {/* 1. Stands */}
      <section className="space-y-2">
        <h4 className="border-b border-slate-100 pb-1.5 text-sm font-bold text-[#0F2537] dark:border-slate-800 dark:text-white">
          أولاً: الوقفات ({report.stands.length})
        </h4>
        {report.stands.length === 0 ? (
          <p className="text-xs text-slate-500">لم تُسجل وقفات في هذا التقرير.</p>
        ) : (
          <div className="space-y-2">
            {report.stands.map((s, idx) => (
              <div key={s.id} className="print-card-avoid-break rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-700">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-[#0F2537] dark:text-white">
                    {idx + 1}. {s.title}
                  </p>
                  <span className="font-mono text-slate-500">
                    {s.locationType}: {s.locationName} · الحضور: {formatNum(s.attendeesCount)}
                  </span>
                </div>
                <p className="mt-1 text-slate-700 dark:text-slate-300">
                  <strong>الوصف:</strong> {s.summary || '-'} · <strong>القائم:</strong> {s.leaderName || '-'}
                </p>
                {s.notes && <p className="mt-0.5 text-slate-500">ملاحظات: {s.notes}</p>}
                {!isPortalPrint && s.attachmentData && (
                  <div className="no-print mt-2">
                    <button
                      type="button"
                      onClick={() => toggleImg(`st_${s.id}`)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1 text-[11px] font-semibold hover:bg-slate-50 dark:border-slate-600"
                    >
                      <ImageIcon className="h-3.5 w-3.5" />
                      <span>{revealedImages[`st_${s.id}`] ? 'إخفاء الصورة' : `عرض الصورة المرفقة (${s.attachmentName || 'صورة'})`}</span>
                    </button>
                    {revealedImages[`st_${s.id}`] && (
                      <img
                        src={s.attachmentData}
                        alt={s.title}
                        loading="lazy"
                        className="mt-2 max-h-48 rounded-lg border border-slate-200 object-contain"
                      />
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 2. Schools */}
      <section className="space-y-2">
        <h4 className="border-b border-slate-100 pb-1.5 text-sm font-bold text-[#0F2537] dark:border-slate-800 dark:text-white">
          ثانياً: تقارير المدارس ({activeSchools.length} نشطة من {report.schoolReports.length})
        </h4>
        {activeSchools.length === 0 ? (
          <p className="text-xs text-slate-500">لا توجد إذاعات أو وقفات أو أنشطة مسجلة في المدارس.</p>
        ) : (
          <div className="space-y-2">
            {activeSchools.map((sr) => (
              <div key={sr.schoolId} className="print-card-avoid-break rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-700">
                <p className="font-bold text-[#0F2537] dark:text-white">
                  {sr.schoolName} <span className="font-normal text-slate-500">({sr.villageName} · {sr.uzlah})</span>
                </p>
                {sr.didBroadcast && (
                  <p className="mt-1 text-slate-700 dark:text-slate-300">
                    • <strong>إذاعة مدرسية:</strong> {sr.broadcastTitle} · الحضور: {formatNum(sr.broadcastAttendees)} طالب · القائم: {sr.broadcastLeader}
                    {sr.broadcastNotes ? ` · المتعلقات: ${sr.broadcastNotes}` : ''}
                  </p>
                )}
                {sr.didStand && sr.stands.map((st, idx) => (
                  <p key={st.id} className="mt-1 text-slate-700 dark:text-slate-300">
                    • <strong>وقفة مدرسية ({idx + 1}):</strong> {st.title} · الحاضرون: {formatNum(st.attendeesCount)} · القائم: {st.leaderName}
                  </p>
                ))}
                {sr.hasOtherActivities && sr.otherActivities.map((act) => (
                  <p key={act.id} className="mt-1 text-slate-700 dark:text-slate-300">
                    • <strong>نشاط ({act.title}):</strong> المشاركون {formatNum(act.count)} · القائم: {act.leaderName} {act.notes ? `· ${act.notes}` : ''}
                  </p>
                ))}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. Mosques */}
      <section className="space-y-2">
        <h4 className="border-b border-slate-100 pb-1.5 text-sm font-bold text-[#0F2537] dark:border-slate-800 dark:text-white">
          ثالثاً: تقارير الجوامع والمساجد ({activeMosques.length} نشط من {report.mosqueReports.length})
        </h4>
        {activeMosques.length === 0 ? (
          <p className="text-xs text-slate-500">لا توجد خواطر أو حلقات قرآن أو خطب/وقفات جمعة مسجلة في المساجد.</p>
        ) : (
          <div className="space-y-2">
            {activeMosques.map((mr) => (
              <div key={mr.mosqueId} className="print-card-avoid-break rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-700">
                <p className="font-bold text-[#0F2537] dark:text-white">
                  {mr.mosqueName} <span className="font-normal text-slate-500">({mr.villageName} · {mr.uzlah})</span>
                </p>
                {mr.hasKhatira && (
                  <p className="mt-1 text-slate-700 dark:text-slate-300">
                    • <strong>خاطرة:</strong> {mr.khatiraTitle} · الحاضرون: {formatNum(mr.khatiraAttendees)} · القائم: {mr.khatiraLeader}
                  </p>
                )}
                {mr.hasQuranCircle && (
                  <div className="mt-1 text-slate-700 dark:text-slate-300">
                    • <strong>حلقات القرآن ({mr.circles.length}):</strong>
                    <ul className="mt-0.5 mr-4 list-disc space-y-0.5">
                      {mr.circles.map((c, idx) => (
                        <li key={c.id}>
                          حلقة {idx + 1}: المعلم <strong>{c.teacherName}</strong> · {formatNum(c.studentsCount)} طالب · {c.levelAndNotes}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {mr.didOfficialKhutbah && (
                  <p className="mt-1 text-slate-700 dark:text-slate-300">
                    • <strong>الخطبة الرسمية:</strong> {mr.khutbahTitle} · الخطيب: {mr.khatibName} · الحاضرون: {formatNum(mr.khutbahAttendees)}
                  </p>
                )}
                {mr.didPostFridayStand && (
                  <p className="mt-1 text-slate-700 dark:text-slate-300">
                    • <strong>وقفة بعد الجمعة:</strong> {mr.postStandTitle} · الحاضرون: {formatNum(mr.postStandAttendees)} · القائم: {mr.postStandLeader}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 4. Village Visits */}
      <section className="space-y-2">
        <h4 className="border-b border-slate-100 pb-1.5 text-sm font-bold text-[#0F2537] dark:border-slate-800 dark:text-white">
          رابعاً: زيارات القرى ({visitedVillages.length} قرية مُزارة)
        </h4>
        {visitedVillages.length === 0 ? (
          <p className="text-xs text-slate-500">لم تُسجل زيارات للقرى في هذا التقرير.</p>
        ) : (
          <div className="space-y-2">
            {visitedVillages.map((vv) => (
              <div key={vv.villageId} className="print-card-avoid-break rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-700">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-[#0F2537] dark:text-white">
                    {!isPortalPrint && onOpenVillage ? (
                      <button type="button" onClick={() => onOpenVillage(vv.villageId)} className="hover:text-teal-700 hover:underline">
                        قرية {vv.villageName}
                      </button>
                    ) : (
                      `قرية ${vv.villageName}`
                    )}
                  </p>
                  <span className="font-mono text-slate-500">{vv.visitDate}</span>
                </div>
                <p className="mt-1 text-slate-700 dark:text-slate-300">
                  <strong>الأعمال المنفذة:</strong> {vv.works}
                </p>
                {vv.metPeople && <p className="mt-0.5 text-slate-700 dark:text-slate-300"><strong>من قوبِل:</strong> {vv.metPeople}</p>}
                {vv.needs && <p className="mt-0.5 text-amber-800 dark:text-amber-300"><strong>الاحتياجات:</strong> {vv.needs}</p>}
                {vv.notes && <p className="mt-0.5 text-slate-500">ملاحظات: {vv.notes}</p>}
                {!isPortalPrint && vv.attachmentData && (
                  <div className="no-print mt-2">
                    <button
                      type="button"
                      onClick={() => toggleImg(`vv_${vv.villageId}`)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1 text-[11px] font-semibold hover:bg-slate-50 dark:border-slate-600"
                    >
                      <ImageIcon className="h-3.5 w-3.5" />
                      <span>{revealedImages[`vv_${vv.villageId}`] ? 'إخفاء الصورة' : `عرض صورة الزيارة (${vv.attachmentName || 'صورة'})`}</span>
                    </button>
                    {revealedImages[`vv_${vv.villageId}`] && (
                      <img
                        src={vv.attachmentData}
                        alt={vv.villageName}
                        loading="lazy"
                        className="mt-2 max-h-48 rounded-lg border border-slate-200 object-contain"
                      />
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 5. Meetings & 6. Courses */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <section className="space-y-2">
          <h4 className="border-b border-slate-100 pb-1.5 text-sm font-bold text-[#0F2537] dark:border-slate-800 dark:text-white">
            خامساً: الاجتماعات ({report.meetings.length})
          </h4>
          {report.meetings.length === 0 ? (
            <p className="text-xs text-slate-500">لا توجد اجتماعات مسجلة.</p>
          ) : (
            report.meetings.map((m, i) => (
              <div key={m.id} className="print-card-avoid-break rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-700">
                <p className="font-bold text-[#0F2537] dark:text-white">
                  {i + 1}. {m.agenda}
                </p>
                <p className="mt-0.5 text-slate-600 dark:text-slate-300">
                  المكان: {m.place} ({m.date}) · الحضور: {formatNum(m.attendeesCount)} ({m.attendees})
                </p>
                <p className="mt-0.5 text-slate-600 dark:text-slate-300">
                  <strong>القرارات:</strong> {m.decisions} · <strong>المنظم:</strong> {m.organizer}
                </p>
              </div>
            ))
          )}
        </section>

        <section className="space-y-2">
          <h4 className="border-b border-slate-100 pb-1.5 text-sm font-bold text-[#0F2537] dark:border-slate-800 dark:text-white">
            سادساً: الدورات ({report.courses.length})
          </h4>
          {report.courses.length === 0 ? (
            <p className="text-xs text-slate-500">لا توجد دورات مسجلة.</p>
          ) : (
            report.courses.map((c, i) => (
              <div key={c.id} className="print-card-avoid-break rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-700">
                <p className="font-bold text-[#0F2537] dark:text-white">
                  {i + 1}. {c.title}
                </p>
                <p className="mt-0.5 text-slate-600 dark:text-slate-300">
                  المكان: {c.locationType} — {c.locationName} · المتدربون: {formatNum(c.traineesCount)}
                </p>
                <p className="mt-0.5 text-slate-600 dark:text-slate-300">
                  <strong>المدرب:</strong> {c.trainerName} · <strong>المدة:</strong> {c.duration}
                </p>
                {c.notes && <p className="mt-0.5 text-slate-500">{c.notes}</p>}
              </div>
            ))
          )}
        </section>
      </div>

      {/* 7. Other Modules */}
      {conductedTopics.length > 0 && (
        <section className="space-y-2">
          <h4 className="border-b border-slate-100 pb-1.5 text-sm font-bold text-[#0F2537] dark:border-slate-800 dark:text-white">
            سابعاً: باقي مواضيع وأقسام التطبيق ({conductedTopics.length})
          </h4>
          <div className="space-y-2">
            {conductedTopics.map((em) => (
              <div key={em.moduleKey} className="print-card-avoid-break rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-700">
                <p className="font-bold text-[#0F2537] dark:text-white">{em.moduleLabel}</p>
                <ul className="mt-1 space-y-1 text-slate-700 dark:text-slate-300">
                  {em.entries.map((e) => (
                    <li key={e.id}>
                      • <strong>{e.targetName}</strong> ({e.where}) — {e.how} · القائم: {e.leader} ({formatNum(e.count)})
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Footer notes & auto-link badge */}
      {(report.summaryNotes || report.linkedSummary) && (
        <div className="print-card-avoid-break rounded-xl border border-teal-200 bg-teal-50/40 p-3 text-xs dark:border-teal-800 dark:bg-teal-950/20">
          {report.summaryNotes && (
            <p className="text-slate-800 dark:text-slate-200">
              <strong>ملاحظات ختامية:</strong> {report.summaryNotes}
            </p>
          )}
          {report.linkedSummary && (
            <p className="mt-1 font-semibold text-teal-800 dark:text-teal-300">
              الربط التلقائي: {report.linkedSummary}
            </p>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60">
        <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
          ملخص التقرير الجاهز للعرض والطباعة والمشاركة (محمي بإذن صاحب التطبيق)
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={handlePrint} className={btnPrimaryClass}>
            <Printer className="h-4 w-4" />
            <span>طباعة / حفظ PDF</span>
          </button>
          <button type="button" onClick={handleDownloadPrintableHtml} className={btnOutlineClass}>
            <Download className="h-4 w-4" />
            <span>ملف للطباعة (HTML)</span>
          </button>
          <button type="button" onClick={handleExportWord} className={btnTealClass}>
            <FileText className="h-4 w-4" />
            <span>تصدير Word</span>
          </button>
          <button type="button" onClick={handleCopyText} className={btnOutlineClass}>
            <Copy className="h-4 w-4" />
            <span>نسخ النص المنسّق</span>
          </button>
        </div>
      </div>

      {renderReportBody(false)}

      {printPortalActive &&
        typeof document !== 'undefined' &&
        createPortal(
          <div id="mortakiz-print-portal" dir="rtl" className="hidden bg-white p-6 text-right text-slate-900 print:block">
            {renderReportBody(true)}
          </div>,
          document.body
        )}
    </div>
  );
};
