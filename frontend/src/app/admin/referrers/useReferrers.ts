import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api, type ReferrerWithStats } from "../api";

export function useReferrers() {
  const [referrers, setReferrers] = useState<ReferrerWithStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editEmail, setEditEmail] = useState("");

  const loadReferrers = async () => {
    try {
      setLoading(true);
      const data = await api.listReferrers();
      setReferrers(data.referrers);
      setError(null);
    } catch (e: any) {
      setError(e.message ?? "Error loading referrers");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReferrers();
  }, []);

  const handleToggle = async (id: number, currentActive: number) => {
    try {
      await api.updateReferrer(id, { active: currentActive ? 0 : 1 });
      await loadReferrers();
    } catch (e: any) {
      setError(e.message ?? "Error toggling referrer");
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await api.deleteReferrer(id);
      await loadReferrers();
      toast.success("Referente desactivado");
    } catch (e: any) {
      setError(e.message ?? "Error deleting referrer");
    }
  };

  const startEdit = (r: ReferrerWithStats) => {
    setEditingId(r.id);
    setEditName(r.name);
    setEditPhone(r.phone ?? "");
    setEditEmail(r.email ?? "");
  };

  const handleSaveEdit = async (id: number) => {
    if (!editName.trim()) return;
    try {
      await api.updateReferrer(id, {
        name: editName.trim(),
        phone: editPhone.trim() || null,
        email: editEmail.trim() || null,
      });
      setEditingId(null);
      await loadReferrers();
    } catch (e: any) {
      setError(e.message ?? "Error updating referrer");
    }
  };

  return {
    referrers,
    loading,
    error,
    loadReferrers,
    expandedId,
    setExpandedId,
    confirmDeleteId,
    setConfirmDeleteId,
    editingId,
    setEditingId,
    editName,
    setEditName,
    editPhone,
    setEditPhone,
    editEmail,
    setEditEmail,
    handleToggle,
    handleDelete,
    startEdit,
    handleSaveEdit,
  };
}
