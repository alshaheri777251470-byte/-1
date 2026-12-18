import React, { useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  Building2,
  FileText,
  FolderKanban,
  GraduationCap,
  MapPin,
  Plus,
  Users,
} from 'lucide-react';
import { DualComparisonChart, HorizontalBarChart, TrendBarChart } from '../components/Charts';
import { btnOutlineClass, btnPrimaryClass, btnTealClass, SectionCard } from '../components/UIPrimitives';
import { countRecordsByModule, getTotalRecordsCount } from '../storage/vaultStorage';
import { MortakizState } from '../types/mortakiz';
import { daysBetween, formatNum, getTodayInfo } from '../utils/dateAndId';

export const DashboardView: React.FC<{
  state: MortakizState;
  onNavigate: (tabKey: string) => void;
  onQuickAction: (action: 'village' | 'school' | 'figure' | 'activity' | 'project' | 'report') => void;
  onOpenVillage: (villageId: string) => void;
}> = ({ state, onNavigate, onQuickAction, onOpenVillage }) => {
  const today = getTodayInfo();

  const metrics = useMemo(() => {
    const activeVillages = state.villages.filter((v) => !v.archived);
    const activeSchools = state.schools.filter((s) => !s.archived);
    const activeMosques = state.mosques.filter((m) => !m.archived);
    const activeFigures = state.figures.filter((f) => !f.archived);
    const activeFacilities = state.facilities.filter((f) => !f.archived);
    const activeProjects = state.projects.filter((p) => !p.archived);
    const activeActivities = state.dailyActivities.filter((a) => !a.archived);
    const activeTasks = state.tasks.filter((t) => !t.archived);
    const activeIssues = state.reportsAndIssues.filter((i) => !i.archived);

    const totalRecords = getTotalRecordsCount(state);
    const totalPop = activeVillages.reduce((s, v) => s + Number(v.pop || 0), 0);
    const totalFamilies = activeVillages.reduce((s, v) => s + Number(v.families || 0), 0);

    const openProjects = activeProjects.filter((p) => p.status !== 'مكتمل').length;
    const completedProjects = activeProjects.filter((p) => p.status === 'مكتمل').length;
    const avgProjectProgress = activeProjects.length
      ? Math.round(activeProjects.reduce((s, p) => s + Number(p.progress || 0), 0) / activeProjects.length)
      : 0;

    const todayActs = activeActivities.filter((a) => a.date === today.iso).length;
    const weekActs = activeActivities.filter((a) => {
      const diff = daysBetween(a.date, today.iso);
      return diff >= 0 && diff <= 7;
    }).length;
    const monthActs = activeActivities.filter((a) => {
      const diff = daysBetween(a.date, today.iso);
      return diff >= 0 && diff <= 30;
    }).length;

    const completedTasks = activeTasks.filter((t) => t.status === 'مكتملة').length;
    const overdueTasks = activeTasks.filter(
      (t) => t.status === 'متأخرة' || (t.status !== 'مكتملة' && t.status !== 'ملغاة' && t.dueDate && t.dueDate < today.iso)
    ).length;

    const followUpIssues = activeIssues.filter((i) => i.status !== 'مكتمل').length;

    const totalTasksAndProjects = activeTasks.length + activeProjects.length;
    const overallCompletion =
      totalTasksAndProjects > 0
        ? Math.round(
            (activeTasks.reduce((s, t) => s + Number(t.progress || 0), 0) +
              activeProjects.reduce((s, p) => s + Number(p.progress || 0), 0)) /
              totalTasksAndProjects
          )
        : 0;

    return {
      totalRecords,
      villagesCount: activeVillages.length,
      totalPop,
      totalFamilies,
      schoolsCount: activeSchools.length,
      mosquesCount: activeMosques.length,
      figuresCount: activeFigures.length,
      facilitiesCount: activeFacilities.length,
      openProjects,
      completedProjects,
      avgProjectProgress,
      todayActs,
      weekActs,
      monthActs,
      followUpIssues,
      completedTasks,
      overdueTasks,
      overallCompletion,
    };
  }, [state, today.iso]);

  // 1. Daily activities trend (last 7 days, using local calendar date to match getTodayInfo)
  const dailyTrend = useMemo(() => {
    const days: Array<{ label: string; value: number }> = [];
    for (let offset = 6; offset >= 0; offset--) {
      const d = new Date();
      d.setDate(d.getDate() - offset);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      const iso = `${y}-${m}-${day}`;
      const count = state.dailyActivities.filter((a) => !a.archived && a.date === iso).length;
      days.push({ label: iso.slice(5), value: count });
    }
    return days;
  }, [state.dailyActivities]);

  // 2. Weekly vs Monthly performance comparison
  const weeklyMonthlyComparison = useMemo(() => {
    const inDays = (dateStr: string, maxDays: number) => {
      const d = daysBetween(dateStr, today.iso);
      return d >= 0 && d <= maxDays;
    };
    return [
      {
        label: 'الأنشطة اليومية',
        primary: state.dailyActivities.filter((a) => !a.archived && inDays(a.date, 7)).length,
        secondary: state.dailyActivities.filter((a) => !a.archived && inDays(a.date, 30)).length,
      },
      {
        label: 'الزيارات الميدانية',
        primary: state.fieldVisits.filter((v) => !v.archived && inDays(v.date, 7)).length,
        secondary: state.fieldVisits.filter((v) => !v.archived && inDays(v.date, 30)).length,
      },
      {
        label: 'المهام المنجزة',
        primary: state.tasks.filter((t) => !t.archived && t.status === 'مكتملة' && inDays(t.dueDate, 7)).length,
        secondary: state.tasks.filter((t) => !t.archived && t.status === 'مكتملة' && inDays(t.dueDate, 30)).length,
      },
      {
        label: 'البلاغات المعالجة',
        primary: state.reportsAndIssues.filter((i) => !i.archived && i.status === 'مكتمل' && inDays(i.date, 7)).length,
        secondary: state.reportsAndIssues.filter((i) => !i.archived && i.status === 'مكتمل' && inDays(i.date, 30)).length,
      },
    ];
  }, [state.dailyActivities, state.fieldVisits, state.reportsAndIssues, state.tasks, today.iso]);

  // 3. Distribution of records by module
  const moduleDist = useMemo(() => {
    const c = countRecordsByModule(state);
    return [
      { label: 'القرى والمحليات', value: c.villages, color: '#0F2537' },
      { label: 'المدارس والتعليم', value: c.schools + c.teachers + c.educationPrograms, color: '#0D9488' },
      { label: 'المساجد والمراكز', value: c.mosques, color: '#1E40AF' },
      { label: 'الشخصيات والكفاءات', value: c.figures, color: '#C89B2B' },
      { label: 'المرافق والخدمات', value: c.facilities, color: '#0F766E' },
      { label: 'الأنشطة اليومية', value: c.dailyActivities, color: '#0284C7' },
      { label: 'الأرشيف والوثائق', value: c.archive, color: '#475569' },
    ];
  }, [state]);

  // 4. Projects by status
  const projectsByStatus = useMemo(() => {
    const statuses = ['مقترح', 'قيد الدراسة', 'معتمد', 'قيد التنفيذ', 'متوقف', 'مكتمل'];
    const colors: Record<string, string> = {
      مقترح: '#64748B',
      'قيد الدراسة': '#0284C7',
      معتمد: '#0F2537',
      'قيد التنفيذ': '#0D9488',
      متوقف: '#DC2626',
      مكتمل: '#16A34A',
    };
    return statuses
      .map((st) => ({
        label: st,
        value: state.projects.filter((p) => !p.archived && p.status === st).length,
        color: colors[st],
      }))
      .filter((d) => d.value > 0 || d.label === 'قيد التنفيذ' || d.label === 'مكتمل');
  }, [state.projects]);

  // 5. Issues/Requests by status
  const issuesByStatus = useMemo(() => {
    const statuses = ['جديد', 'قيد المعالجة', 'مكتمل', 'مؤجل'];
    const colors: Record<string, string> = {
      جديد: '#0284C7',
      'قيد المعالجة': '#C89B2B',
      مكتمل: '#16A34A',
      مؤجل: '#DC2626',
    };
    return statuses.map((st) => ({
      label: st,
      value: state.reportsAndIssues.filter((i) => !i.archived && i.status === st).length,
      color: colors[st],
    }));
  }, [state.reportsAndIssues]);

  // 6. Completion across periods
  const periodCompletion = useMemo(() => {
    const inRange = (dateStr: string, minD: number, maxD: number) => {
      const diff = daysBetween(dateStr, today.iso);
      return diff >= minD && diff <= maxD;
    };
    return [
      {
        label: 'متوسط إنجاز المشاريع (%)',
        primary: metrics.avgProjectProgress,
        secondary: metrics.overallCompletion,
      },
      {
        label: 'الأنشطة (آخر 7 أيام / 8-30 يوم)',
        primary: state.dailyActivities.filter((a) => !a.archived && inRange(a.date, 0, 7)).length,
        secondary: state.dailyActivities.filter((a) => !a.archived && inRange(a.date, 8, 30)).length,
      },
      {
        label: 'المهام (مكتملة / متأخرة)',
        primary: metrics.completedTasks,
        secondary: metrics.overdueTasks,
      },
    ];
  }, [metrics.avgProjectProgress, metrics.completedTasks, metrics.overdueTasks, metrics.overallCompletion, state.dailyActivities, today.iso]);

  const kpis = [
    { label: 'إجمالي السجلات', value: formatNum(metrics.totalRecords), icon: FileText },
    { label: 'القرى والمحليات', value: formatNum(metrics.villagesCount), icon: MapPin },
    { label: 'السكان والأسر', value: `${formatNum(metrics.totalPop)} / ${formatNum(metrics.totalFamilies)}`, icon: Users },
    { label: 'المدارس التعليمية', value: formatNum(metrics.schoolsCount), icon: GraduationCap },
    { label: 'المساجد والمراكز', value: formatNum(metrics.mosquesCount), icon: Building2 },
    { label: 'الكفاءات والشخصيات', value: formatNum(metrics.figuresCount), icon: Award },
    { label: 'المرافق والخدمات', value: formatNum(metrics.facilitiesCount), icon: Activity },
    { label: 'المشاريع (مفتوح / منجز)', value: `${metrics.openProjects} / ${metrics.completedProjects}`, icon: FolderKanban },
    { label: 'الأنشطة (اليوم / الأسبوع / الشهر)', value: `${metrics.todayActs} / ${metrics.weekActs} / ${metrics.monthActs}`, icon: Activity },
    { label: 'الطلبات قيد المتابعة', value: formatNum(metrics.followUpIssues), icon: AlertTriangle },
    { label: 'المهام (مكتملة / متأخرة)', value: `${metrics.completedTasks} / ${metrics.overdueTasks}`, icon: FolderKanban },
    { label: 'نسبة الإنجاز (العام / المشاريع)', value: `${metrics.overallCompletion}% / ${metrics.avgProjectProgress}%`, icon: Activity },
  ];

  return (
    <div className="space-y-6">
      {/* Executive Header Banner + Quick Shortcuts */}
      <div className="rounded-2xl border border-slate-200 bg-[#0F2537] p-6 text-white dark:border-slate-700">
        <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div>
            <p className="text-xs font-medium text-amber-300">
              {state.meta.uzlah} · {state.meta.district} · {state.meta.governorate}
            </p>
            <h1 className="mt-1 text-xl font-bold tracking-tight sm:text-2xl">
              لوحة القيادة التنفيذية لنظام مرتكز
            </h1>
            <p className="mt-1 text-xs text-slate-300">
              {today.dayName} {today.hijri} · {today.iso} · المسؤول: {state.central.managerName}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => onQuickAction('village')} className={btnTealClass}>
              <Plus className="h-4 w-4" />
              <span>إضافة قرية</span>
            </button>
            <button type="button" onClick={() => onQuickAction('school')} className={btnOutlineClass}>
              <Plus className="h-4 w-4" />
              <span>إضافة مدرسة</span>
            </button>
            <button type="button" onClick={() => onQuickAction('figure')} className={btnOutlineClass}>
              <Plus className="h-4 w-4" />
              <span>إضافة شخصية</span>
            </button>
            <button type="button" onClick={() => onQuickAction('activity')} className={btnOutlineClass}>
              <Plus className="h-4 w-4" />
              <span>إضافة نشاط</span>
            </button>
            <button type="button" onClick={() => onQuickAction('project')} className={btnOutlineClass}>
              <Plus className="h-4 w-4" />
              <span>إضافة مشروع</span>
            </button>
            <button type="button" onClick={() => onQuickAction('report')} className={btnPrimaryClass}>
              <FileText className="h-4 w-4" />
              <span>إنشاء تقرير جديد</span>
            </button>
          </div>
        </div>
      </div>

      {/* Overdue Alert Banner (Only shown if overdue tasks or issues exist) */}
      {metrics.overdueTasks > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            <span>تنبيه متابعة: يوجد {metrics.overdueTasks} مهام متأخرة عن موعد الاستحقاق وتحتاج إجراءً.</span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('tasks')}
            className="min-h-[40px] rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100 dark:bg-amber-900 dark:text-amber-100"
          >
            مراجعة المهام المتأخرة
          </button>
        </div>
      )}

      {/* 12 Live KPI Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((item, idx) => {
          const Icon = item.icon;
          return (
            <div
              key={idx}
              className="flex items-start justify-between rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900"
            >
              <div>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{item.label}</p>
                <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-[#0F2537] dark:text-white">
                  {item.value}
                </p>
              </div>
              <Icon className="h-5 w-5 text-teal-600 dark:text-teal-400" />
            </div>
          );
        })}
      </div>

      {/* 6 Real Data-Driven Charts */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <TrendBarChart
          title="اتجاه الأنشطة اليومية"
          subtitle="آخر 7 أيام من السجل الفعلي"
          data={dailyTrend}
          accentColor="#0D9488"
        />
        <DualComparisonChart
          title="مقارنة الأداء الأسبوعي والشهري"
          subtitle="عدد السجلات المنجزة"
          primaryLabel="آخر 7 أيام"
          secondaryLabel="آخر 30 يوماً"
          data={weeklyMonthlyComparison}
        />
        <HorizontalBarChart
          title="توزيع السجلات حسب الوحدات"
          subtitle="إحصاء حي من قاعدة البيانات"
          data={moduleDist}
          unitLabel="سجل"
        />
        <HorizontalBarChart
          title="توزيع المشاريع حسب الحالة"
          subtitle={`${state.projects.filter((p) => !p.archived).length} مشروع`}
          data={projectsByStatus}
          unitLabel="مشروع"
        />
        <HorizontalBarChart
          title="توزيع الطلبات والبلاغات حسب المعالجة"
          subtitle={`${state.reportsAndIssues.filter((i) => !i.archived).length} طلب/بلاغ`}
          data={issuesByStatus}
          unitLabel="بلاغ"
        />
        <DualComparisonChart
          title="مقارنة الإنجاز بين الفترات والمؤشرات"
          subtitle="مقارنة كمية من البيانات الحالية"
          primaryLabel="الفترة الحالية / المكتمل"
          secondaryLabel="الإجمالي / المتأخر"
          data={periodCompletion}
        />
      </div>

      {/* Recent Operations & Latest Reports */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SectionCard
          title="آخر العمليات والتعديلات"
          subtitle="سجل العمليات الزمني الفعلي"
          actions={
            <button type="button" onClick={() => onNavigate('opsLog')} className={btnOutlineClass}>
              عرض السجل الكامل
            </button>
          }
        >
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {state.operationsLog.slice(0, 6).map((op) => (
              <div key={op.id} className="flex items-start justify-between gap-3 py-2.5 text-xs">
                <div>
                  <p className="font-semibold text-slate-900 dark:text-white">{op.recordTitle}</p>
                  <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                    {op.action} · {op.moduleLabel} · {op.result}
                  </p>
                </div>
                <span className="shrink-0 font-mono tabular-nums text-slate-400">
                  {op.timestamp.slice(0, 16).replace('T', ' ')}
                </span>
              </div>
            ))}
          </div>
        </SectionCard>

        <SectionCard
          title="آخر التقارير والأنشطة المرفوعة"
          subtitle="روابط مباشرة إلى بطاقات القرى"
          actions={
            <button type="button" onClick={() => onNavigate('daily')} className={btnOutlineClass}>
              فتح السجل اليومي
            </button>
          }
        >
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {state.dailyActivities
              .filter((a) => !a.archived)
              .slice(0, 6)
              .map((act) => (
                <div key={act.id} className="flex items-start justify-between gap-3 py-2.5 text-xs">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-white">{act.title}</p>
                    <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                      {act.type} ·{' '}
                      {act.villageId ? (
                        <button
                          type="button"
                          onClick={() => onOpenVillage(act.villageId!)}
                          className="font-semibold text-teal-700 underline-offset-2 hover:underline dark:text-teal-400"
                        >
                          {act.village}
                        </button>
                      ) : (
                        act.village
                      )}{' '}
                      · {act.status || 'منفذ'}
                    </p>
                  </div>
                  <span className="shrink-0 font-mono tabular-nums text-slate-500">{act.date}</span>
                </div>
              ))}
          </div>
        </SectionCard>
      </div>
    </div>
  );
};
