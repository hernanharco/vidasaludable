import { useState, type FormEvent } from "react";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";

export function NewReferrerForm({
  open,
  onSubmit,
  saving,
  saveError,
}: {
  /** Visibility only. The component stays MOUNTED while closed so the typed
   * fields survive a cancel-then-reopen, exactly as they did when this state
   * lived in the page. */
  open: boolean;
  onSubmit: (values: { code: string; name: string; phone: string; email: string }) => void;
  saving: boolean;
  saveError: string | null;
}) {
  const [newCode, setNewCode] = useState("");
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newEmail, setNewEmail] = useState("");

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    onSubmit({ code: newCode, name: newName, phone: newPhone, email: newEmail });
  };

  // After the hooks: returning early keeps this component mounted, so the
  // field state is not lost when the page hides the form.
  if (!open) return null;

  return (
    <form onSubmit={handleCreate} className="bg-white rounded-xl border border-stone-200 p-4 space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <label className="text-xs text-stone-600">
          Código de acceso *
          <Input
            value={newCode}
            onChange={(e) => setNewCode(e.target.value)}
            placeholder="Ej: 7023369988"
            required
          />
        </label>
        <label className="text-xs text-stone-600">
          Nombre completo *
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Ej: Hernan Arango"
            required
          />
        </label>
        <label className="text-xs text-stone-600">
          Teléfono (opcional)
          <Input
            value={newPhone}
            onChange={(e) => setNewPhone(e.target.value)}
            placeholder="Teléfono"
          />
        </label>
        <label className="text-xs text-stone-600">
          Email (opcional)
          <Input
            type="email"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            placeholder="correo@ejemplo.com"
          />
        </label>
      </div>
      {saveError && (
        <p className="text-xs text-red-600">{saveError}</p>
      )}
      <Button type="submit" disabled={saving} className="bg-emerald-600 hover:bg-emerald-700">
        {saving ? "Guardando..." : "Crear Referente"}
      </Button>
    </form>
  );
}
