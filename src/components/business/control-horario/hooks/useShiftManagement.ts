"use client";

import { useState } from "react";
import { SchedulesService } from "../../../../services/schedules";
import {
  getDelifoodDefaultHours,
  getDelifoodEffectiveHours,
} from "../delifoodShiftHours";
import type { ScheduleData, DelifoodHoursData, ConfirmModalState, DelifoodModalState } from "../types";
import type { ConfiguredShiftHours } from "@/utils/companyShiftHours";
import type { CalendarDay } from "../calendarPeriod";

interface Props {
  empresa: string;
  empresas: { value: string; employees?: { name: string; hoursPerShift?: number }[] }[];
  scheduleData: ScheduleData;
  setScheduleData: (cb: (prev: ScheduleData) => ScheduleData) => void;
  delifoodHoursData: DelifoodHoursData;
  setDelifoodHoursData: (cb: (prev: DelifoodHoursData) => DelifoodHoursData) => void;
  user: { role?: string } | null;
  showToast: (msg: string, type: "success" | "error" | "warning") => void;
  usesConfiguredShiftHours: boolean;
  configuredShiftHours: ConfiguredShiftHours | null;
}

export function useShiftManagement(props: Props) {
  const {
    empresa, empresas, scheduleData, setScheduleData,
    delifoodHoursData, setDelifoodHoursData,
    user, showToast,
    usesConfiguredShiftHours,
    configuredShiftHours,
  } = props;

  const [confirmModal, setConfirmModal] = useState<ConfirmModalState>({
    open: false, message: "", onConfirm: null, actionType: "assign",
  });
  const [modalLoading, setModalLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [delifoodModal, setDelifoodModal] = useState<DelifoodModalState>({
    isOpen: false, employeeName: "", year: 0, month: 0, day: 0, shift: "", currentHours: 0,
  });
  const [pendingCellValues, setPendingCellValues] = useState<ScheduleData>({});

  const isAdmin = user?.role === "admin" || user?.role === "superadmin";

  const canEditDate = (date: CalendarDay) => {
    if (user?.role !== "user") return true;
    const cellDate = new Date(date.year, date.month, date.day);
    cellDate.setHours(0, 0, 0, 0);
    const ref = new Date();
    const quincenaStart = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() <= 15 ? 1 : 16);
    return cellDate >= quincenaStart;
  };

  const updateScheduleCell = async (employeeName: string, date: CalendarDay, newValue: string) => {
    const dayKey = date.day.toString();
    const currentValue = scheduleData[employeeName]?.[dayKey] || "";
    const setPendingValue = () => {
      setPendingCellValues((prev) => ({
        ...prev,
        [employeeName]: { ...(prev[employeeName] || {}), [dayKey]: newValue },
      }));
    };
    const clearPendingValue = () => {
      setPendingCellValues((prev) => {
        if (!prev[employeeName] || !(dayKey in prev[employeeName])) return prev;
        const nextEmployee = { ...prev[employeeName] };
        delete nextEmployee[dayKey];
        const next = { ...prev };
        if (Object.keys(nextEmployee).length > 0) next[employeeName] = nextEmployee;
        else delete next[employeeName];
        return next;
      });
    };

    if (newValue && ["V", "I"].includes(newValue) && !isAdmin) {
      showToast(`Solo ADMIN puede asignar "${newValue === "V" ? "Vacaciones" : "Incapacidad"}.`, "error");
      return;
    }

    if (!usesConfiguredShiftHours && newValue && ["N", "D"].includes(newValue)) {
      const existing = Object.keys(scheduleData).find(
        (emp) => emp !== employeeName && scheduleData[emp]?.[dayKey] === newValue,
      );
      if (existing) {
        showToast(`"${newValue}" ya asignado a ${existing} el día ${date.day}.`, "error");
        return;
      }
    }

    if (!usesConfiguredShiftHours && newValue === "L") {
      const count = Object.keys(scheduleData).filter(
        (emp) => emp !== employeeName && scheduleData[emp]?.[dayKey] === "L",
      ).length;
      if (count >= 2) {
        showToast(`Máximo 2 empleados con "L" el día ${date.day}.`, "error");
        return;
      }
    }

    const needsConfirm = !currentValue && ["N", "D", "L", "V", "I"].includes(newValue);
    const needsChangeConfirm = currentValue && ["N", "D", "L", "V", "I"].includes(currentValue) && currentValue !== newValue;

    if (needsConfirm || needsChangeConfirm) {
      const stateLabels: Record<string, string> = { V: "Vacaciones", I: "Incapacidad", L: "Libre", N: "Nocturno", D: "Diurno" };
      let msg: string;
      let actionType: "assign" | "delete" | "change" = needsChangeConfirm ? "change" : "assign";

      if (needsChangeConfirm && (newValue === "" || newValue.trim() === "")) {
        msg = `¿Eliminar "${stateLabels[currentValue]}" de ${employeeName} el día ${date.day}?`;
        actionType = "delete";
      } else if (needsChangeConfirm) {
        msg = `¿Cambiar a ${employeeName} el día ${date.day} de "${stateLabels[currentValue]}" a "${stateLabels[newValue]}"?`;
      } else {
        msg = newValue === "V" ? `¿Vacaciones a ${employeeName} el día ${date.day}?`
          : newValue === "I" ? `¿Incapacidad a ${employeeName} el día ${date.day}?`
          : `¿Asignar "${newValue}" a ${employeeName} el día ${date.day}?`;
      }

      setPendingValue();
      setConfirmModal({
        open: true, message: msg,
        onConfirm: async () => {
          setModalLoading(true);
          await doUpdate();
          setModalLoading(false);
          setConfirmModal({ open: false, message: "", onConfirm: null, actionType: "assign" });
        },
        actionType,
      });
      return;
    }

    setPendingValue();
    await doUpdate();

    async function doUpdate() {
      try {
        setSaving(true);
        const hoursPerShift = empresas
          .find((e) => e.value === empresa)
          ?.employees?.find((e) => e.name === employeeName)?.hoursPerShift;
        const configuredHours = getDelifoodDefaultHours(
          newValue,
          configuredShiftHours,
        );
        await SchedulesService.updateScheduleShift(
          empresa,
          employeeName,
          date.year,
          date.month,
          date.day,
          newValue,
          usesConfiguredShiftHours
            ? {
                horasPorDia: configuredHours > 0 ? configuredHours : null,
              }
            : { horasPorDia: hoursPerShift },
        );
        setScheduleData((prev) => ({
          ...prev,
          [employeeName]: { ...(prev[employeeName] || {}), [dayKey]: newValue },
        }));
        if (usesConfiguredShiftHours) {
          setDelifoodHoursData((prev) => {
            const nextEmployee = { ...(prev[employeeName] || {}) };
            if (configuredHours > 0) {
              nextEmployee[dayKey] = { hours: configuredHours };
            } else {
              delete nextEmployee[dayKey];
            }
            return {
              ...prev,
              [employeeName]: nextEmployee,
            };
          });
        }
        clearPendingValue();
        showToast(newValue.trim() ? "Horario actualizado" : "Turno eliminado", "success");
      } catch {
        clearPendingValue();
        showToast("Error al actualizar el horario", "error");
      } finally {
        setSaving(false);
      }
    }
  };

  const cancelConfirmModal = () => {
    setPendingCellValues({});
    setConfirmModal({ open: false, message: "", onConfirm: null, actionType: "assign" });
  };

  const handleCellChange = (employeeName: string, date: CalendarDay, value: string) => {
    if (!canEditDate(date)) {
      showToast("No puedes editar días de quincenas pasadas.", "warning");
      return;
    }
    const currentValue = scheduleData[employeeName]?.[date.day.toString()] || "";
    if (!isAdmin && ["V", "I"].includes(currentValue)) {
      showToast(`Solo ADMIN puede modificar "${currentValue === "V" ? "Vacaciones" : "Incapacidad"}.`, "error");
      return;
    }
    updateScheduleCell(employeeName, date, value);
  };

  const handleDelifoodHoursOpen = (employeeName: string, date: CalendarDay) => {
    if (!canEditDate(date)) {
      showToast("No puedes editar días de quincenas pasadas.", "warning");
      return;
    }
    const shift = scheduleData[employeeName]?.[date.day.toString()] || "";
    if (!shift) return;
    const savedHours = delifoodHoursData[employeeName]?.[date.day.toString()]?.hours;
    const currentHours = getDelifoodEffectiveHours(
      shift,
      savedHours,
      configuredShiftHours,
    );
    setDelifoodModal({ isOpen: true, employeeName, year: date.year, month: date.month, day: date.day, shift, currentHours });
  };

  const handleDelifoodHoursSave = async (hours: number) => {
    const { employeeName, year, month, day } = delifoodModal;
    if (!empresa || !employeeName) return;

    if (!canEditDate({ year, month, day, key: "" })) {
      showToast("No puedes editar días de quincenas pasadas.", "warning");
      throw new Error("No se puede editar este día.");
    }

    try {
      setSaving(true);
      await SchedulesService.updateScheduleHours(empresa, employeeName, year, month, day, hours);
      if (hours <= 0) {
        setScheduleData((prev) => {
          const nextEmployee = { ...(prev[employeeName] || {}) };
          delete nextEmployee[day.toString()];
          return { ...prev, [employeeName]: nextEmployee };
        });
      }
      setDelifoodHoursData((prev) => {
        const nextEmployee = { ...(prev[employeeName] || {}) };
        if (hours <= 0) {
          delete nextEmployee[day.toString()];
        } else {
          nextEmployee[day.toString()] = { hours };
        }
        return { ...prev, [employeeName]: nextEmployee };
      });
      showToast(hours <= 0 ? "Registro eliminado" : "Horas guardadas", "success");
    } catch (error) {
      showToast("Error al guardar horas", "error");
      throw error;
    } finally {
      setSaving(false);
    }
  };

  return {
    saving, confirmModal, setConfirmModal, modalLoading,
    delifoodModal, setDelifoodModal,
    pendingCellValues, cancelConfirmModal,
    updateScheduleCell, handleCellChange,
    handleDelifoodHoursOpen,
    handleDelifoodCellClick: handleDelifoodHoursOpen,
    handleDelifoodHoursSave,
  };
}
