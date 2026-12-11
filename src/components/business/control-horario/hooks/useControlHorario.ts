"use client";

import { useState, useEffect } from "react";
import { EmpresasService } from "../../../../services/empresas";
import { useAuth } from "../../../../hooks/useAuth";
import useToast from "../../../../hooks/useToast";
import { useUnlockPastDays } from "../../../../hooks/useUnlockPastDays";
import { filterEmpresasByUser, resolveEmpresaValue } from "../utils";
import type { MappedEmpresa } from "../types";
import type { User as FirestoreUser } from "../../../../types/firestore";
import { useCalendarState } from "./useCalendarState";
import { useScheduleData } from "./useScheduleData";
import { useShiftManagement } from "./useShiftManagement";
import { useIncompleteDaysAlert } from "./useIncompleteDaysAlert";
import { useScheduleExport } from "./useScheduleExport";

export function useControlHorario(propUser?: FirestoreUser | null) {
  const { user: authUser } = useAuth();
  const { showToast } = useToast();
  const unlockPastDays = useUnlockPastDays();

  const user = propUser || authUser;
  const assignedEmpresa = user?.ownercompanie;

  // Empresa loading
  const [empresas, setEmpresas] = useState<MappedEmpresa[]>([]);
  const [loading, setLoading] = useState(true);
  const [empresa, setEmpresa] = useState("");
  const [empresaKey, setEmpresaKey] = useState("");
  const [assignedEmpresaValue, setAssignedEmpresaValue] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const all = await EmpresasService.getAllEmpresas();
        const mapped = filterEmpresasByUser(all, user);
        setEmpresas(mapped);
        if (assignedEmpresa && mapped.length > 0) {
          const r = resolveEmpresaValue(assignedEmpresa, mapped);
          const matchedEmpresa = mapped.find((item) => item.value === r);
          if (r) {
            setAssignedEmpresaValue(r);
            if (!empresa) setEmpresa(r);
            if (!empresaKey && matchedEmpresa) setEmpresaKey(matchedEmpresa.key);
          }
          else setAssignedEmpresaValue(null);
        }
      } catch (e) { console.error(e); }
      finally { setLoading(false); }
    })();
  }, [user, assignedEmpresa, empresa, empresaKey]);

  useEffect(() => {
    if (!user) return;
    const matchedEmpresa = empresas.find((item) => item.value === assignedEmpresaValue);
    if (user.role === "user" && assignedEmpresaValue) {
      setEmpresa(assignedEmpresaValue);
      if (matchedEmpresa) setEmpresaKey(matchedEmpresa.key);
    } else if (assignedEmpresaValue && !empresa) {
      setEmpresa(String(assignedEmpresaValue));
      if (matchedEmpresa) setEmpresaKey(matchedEmpresa.key);
    }
  }, [user, empresa, empresas, assignedEmpresaValue]);

  useEffect(() => {
    if (!empresa || empresaKey) return;
    const matchedEmpresa = empresas.find((item) => item.value === empresa);
    if (matchedEmpresa) setEmpresaKey(matchedEmpresa.key);
  }, [empresa, empresaKey, empresas]);

  useEffect(() => {
    const forced = assignedEmpresaValue;
    if (user?.role === "user" && forced && empresa && empresa !== forced) {
      setEmpresa(forced);
      showToast(`Acceso restringido a: ${forced}`, "error");
    }
  }, [empresa, user, assignedEmpresaValue, assignedEmpresa, showToast]);

  const handleEmpresaChange = (newEmpresa: string) => {
    if (user?.role === "user") { showToast("No puedes cambiar de empresa", "error"); return; }
    const selectedEmpresa = empresas.find((item) => item.key === newEmpresa);
    setEmpresaKey(selectedEmpresa?.key || "");
    setEmpresa(selectedEmpresa?.value || newEmpresa);
  };

  // Unlock past days
  const [editPastDaysEnabled, setEditPastDaysEnabled] = useState(false);
  const [unlockPastDaysModal, setUnlockPastDaysModal] = useState(false);
  const [showUnlockPassword, setShowUnlockPassword] = useState(false);

  useEffect(() => {
    if (user?.role === "user") setEditPastDaysEnabled(unlockPastDays.unlocked);
    else if (user?.role === "admin" || user?.role === "superadmin") setEditPastDaysEnabled(true);
  }, [unlockPastDays.unlocked, user?.role]);

  useEffect(() => {
    if (unlockPastDays.unlocked && unlockPastDaysModal) setUnlockPastDaysModal(false);
  }, [unlockPastDays.unlocked, unlockPastDaysModal]);

  // Sub-hooks
  const cal = useCalendarState();
  const selectedEmpresaMeta =
    empresas.find((item) => item.key === empresaKey) ||
    empresas.find((item) => item.value === empresa);
  const configuredShiftHours = selectedEmpresaMeta?.configuredShiftHours ?? null;
  const usesConfiguredShiftHours = configuredShiftHours !== null;
  const names = Array.from(new Set(selectedEmpresaMeta?.names || []));

  const sd = useScheduleData({
    empresa, namesList: names,
    year: cal.year, month: cal.month,
    selectedPeriod: cal.selectedPeriod, fullMonthView: cal.fullMonthView,
    calendarDays: cal.calendarDays,
    usesConfiguredShiftHours, configuredShiftHours,
    user, assignedEmpresaValue, showToast,
  });

  const shift = useShiftManagement({
    empresa, empresas, usesConfiguredShiftHours, configuredShiftHours,
    scheduleData: sd.scheduleData, setScheduleData: sd.setScheduleData,
    delifoodHoursData: sd.delifoodHoursData, setDelifoodHoursData: sd.setDelifoodHoursData,
    user, showToast,
  });

  useIncompleteDaysAlert({
    empresa, usesConfiguredShiftHours,
    selectedPeriod: cal.selectedPeriod, fullMonthView: cal.fullMonthView,
    calendarDays: cal.calendarDays,
    scheduleData: sd.scheduleData, empresas, showToast,
  });

  const exp = useScheduleExport({
    user, names, empresa, empresas,
    daysToShow: cal.daysToShow,
    calendarDays: cal.calendarDays,
    fullMonthView: cal.fullMonthView, viewMode: cal.viewMode,
    monthName: cal.monthName, periodLabel: cal.periodLabel, month: cal.month, year: cal.year,
    selectedPeriod: cal.selectedPeriod,
    isDelifoodEmpresa: usesConfiguredShiftHours,
    configuredShiftHours,
    scheduleData: sd.scheduleData, delifoodHoursData: sd.delifoodHoursData, showToast,
  });

  return {
    showToast,
    user, empresas, loading, empresa, empresaKey, setEmpresa,
    assignedEmpresa, assignedEmpresaValue,
    scheduleData: sd.scheduleData,
    saving: shift.saving,
    selectedPeriod: cal.selectedPeriod, setSelectedPeriod: cal.setSelectedPeriod,
    fullMonthView: cal.fullMonthView, setFullMonthView: cal.setFullMonthView,
    viewMode: cal.viewMode, setViewMode: cal.setViewMode,
    confirmModal: shift.confirmModal, setConfirmModal: shift.setConfirmModal,
    cancelConfirmModal: shift.cancelConfirmModal,
    modalLoading: shift.modalLoading,
    editPastDaysEnabled, setEditPastDaysEnabled,
    unlockPastDaysModal, setUnlockPastDaysModal,
    showUnlockPassword, setShowUnlockPassword,
    unlockPastDays,
    isExporting: exp.isExporting,
    qrState: exp.qrState, setQrState: exp.setQrState,
    usesConfiguredShiftHours, configuredShiftHours, names,
    year: cal.year, month: cal.month, monthName: cal.monthName, periodLabel: cal.periodLabel, daysInMonth: cal.daysInMonth, calendarDays: cal.calendarDays, daysToShow: cal.daysToShow,
    delifoodHoursData: sd.delifoodHoursData,
    pendingCellValues: shift.pendingCellValues,
    delifoodModal: shift.delifoodModal, setDelifoodModal: shift.setDelifoodModal,
    handleEmpresaChange,
    changeMonth: cal.changeMonth,
    updateScheduleCell: shift.updateScheduleCell,
    handleCellChange: shift.handleCellChange,
    handleDelifoodHoursOpen: shift.handleDelifoodHoursOpen,
    handleDelifoodCellClick: shift.handleDelifoodCellClick,
    handleDelifoodHoursSave: shift.handleDelifoodHoursSave,
    exportScheduleAsImage: exp.exportScheduleAsImage,
    exportQuincenaToPNG: exp.exportQuincenaToPNG,
    workedRangeModalOpen: exp.workedRangeModalOpen,
    workedRangeStartDate: exp.workedRangeStartDate,
    workedRangeEndDate: exp.workedRangeEndDate,
    workedRangeRows: exp.workedRangeRows,
    workedRangeGenerated: exp.workedRangeGenerated,
    isGeneratingWorkedRange: exp.isGeneratingWorkedRange,
    workedRangeQuickRange: exp.workedRangeQuickRange,
    workedRangeTodayKey: exp.workedRangeTodayKey,
    workedRangeFromCalendarOpen: exp.workedRangeFromCalendarOpen,
    workedRangeToCalendarOpen: exp.workedRangeToCalendarOpen,
    workedRangeFromCalendarMonth: exp.workedRangeFromCalendarMonth,
    workedRangeToCalendarMonth: exp.workedRangeToCalendarMonth,
    workedRangeFromCalendarRef: exp.workedRangeFromCalendarRef,
    workedRangeToCalendarRef: exp.workedRangeToCalendarRef,
    workedRangeFromButtonRef: exp.workedRangeFromButtonRef,
    workedRangeToButtonRef: exp.workedRangeToButtonRef,
    openWorkedRangeModal: exp.openWorkedRangeModal,
    closeWorkedRangeModal: exp.closeWorkedRangeModal,
    setWorkedRangeStartDate: exp.setWorkedRangeStartDate,
    setWorkedRangeEndDate: exp.setWorkedRangeEndDate,
    setWorkedRangeQuickRange: exp.setWorkedRangeQuickRange,
    setWorkedRangeFromCalendarOpen: exp.setWorkedRangeFromCalendarOpen,
    setWorkedRangeToCalendarOpen: exp.setWorkedRangeToCalendarOpen,
    setWorkedRangeFromCalendarMonth: exp.setWorkedRangeFromCalendarMonth,
    setWorkedRangeToCalendarMonth: exp.setWorkedRangeToCalendarMonth,
    generateWorkedRange: exp.generateWorkedRange,
    exportWorkedRangeImage: exp.exportWorkedRangeImage,
    formatWorkedRangeDateToDisplay: exp.formatWorkedRangeDateToDisplay,
    closeQR: exp.closeQR,
  };
}
