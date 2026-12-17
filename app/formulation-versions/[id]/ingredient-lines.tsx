"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { notify } from "@/lib/ui/toast";

type Line = {
  id: string;
  materialName: string;
  rawMaterialId: string | null;
  quantity: string;
  unit: string;
  percentage: string | null;
  technicalNotes: string | null;
};

type RawMaterialOption = { id: string; name: string; defaultUnit: string; supplierName: string | null };

export function IngredientLines({
  versionId,
  lines,
  editable,
  rawMaterials,
}: {
  versionId: string;
  lines: Line[];
  editable: boolean; // DRAFT status + NPD Executive/Admin
  // "Research -> identify ingredients -> ingredients selection" — this is
  // that selection step. Picking a catalog entry (lib/inventory/scope.ts's
  // /raw-materials) auto-fills the name/unit and records rawMaterialId, so
  // a formulation's ingredients are traceable back to the supplier/COA
  // record instead of being disconnected free text. A material not yet in
  // the catalog can still be typed by hand ("Not in catalog, type below").
  rawMaterials: RawMaterialOption[];
}) {
  const router = useRouter();
  const [selectedRawMaterialId, setSelectedRawMaterialId] = useState("");
  const [materialName, setMaterialName] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState("");
  const [percentage, setPercentage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  function onPickRawMaterial(id: string) {
    setSelectedRawMaterialId(id);
    const match = rawMaterials.find((m) => m.id === id);
    if (match) {
      setMaterialName(match.name);
      setUnit(match.defaultUnit);
    } else {
      setMaterialName("");
      setUnit("");
    }
  }

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/formulation-versions/${versionId}/ingredient-lines`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          materialName,
          rawMaterialId: selectedRawMaterialId || undefined,
          quantity,
          unit,
          percentage: percentage || undefined,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Could not add that ingredient line.");
        return;
      }
      setSelectedRawMaterialId("");
      setMaterialName("");
      setQuantity("");
      setUnit("");
      setPercentage("");
      notify("Ingredient added");
      router.refresh();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(id: string) {
    setDeletingId(id);
    setError(null);
    try {
      const res = await fetch(`/api/ingredient-lines/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Could not remove that line.");
        return;
      }
      notify("Ingredient removed");
      router.refresh();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div>
      {error ? <p role="alert" className="fm-form-error">{error}</p> : null}

      {lines.length === 0 ? (
        <p className="fm-muted">No ingredient lines yet.</p>
      ) : (
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: ".92rem" }}>
          <thead>
            <tr style={{ textAlign: "left", borderBottom: "1px solid #ccc" }}>
              <th>Material</th>
              <th>Source</th>
              <th>Quantity</th>
              <th>Unit</th>
              <th>%</th>
              {editable ? <th /> : null}
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.id}>
                <td>{line.materialName}</td>
                <td style={{ padding: "4px 6px", fontSize: ".8rem", color: line.rawMaterialId ? "#2a7a2a" : "#5f5f5f" }}>
                  {line.rawMaterialId ? "Catalog" : "Manual"}
                </td>
                <td>{line.quantity}</td>
                <td>{line.unit}</td>
                <td>{line.percentage ?? "—"}</td>
                {editable ? (
                  <td>
                    <button disabled={deletingId === line.id} onClick={() => handleDelete(line.id)}>
                      {deletingId === line.id ? "Removing…" : "Remove"}
                    </button>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {editable ? (
        <form onSubmit={handleAdd} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end", marginTop: 12 }}>
          <label style={{ minWidth: 220 }}>
            Select from materials catalog
            <select
              value={selectedRawMaterialId}
              onChange={(e) => onPickRawMaterial(e.target.value)}

            >
              <option value="">Not in catalog — type below</option>
              {rawMaterials.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                  {m.supplierName ? ` (${m.supplierName})` : ""}
                </option>
              ))}
            </select>
          </label>
          <label style={{ minWidth: 160 }}>
            Material name
            <input
              value={materialName}
              onChange={(e) => {
                setMaterialName(e.target.value);
                setSelectedRawMaterialId(""); // hand-editing detaches it from the catalog pick
              }}
              required

            />
          </label>
          <label style={{ width: 100 }}>
            Quantity
            <input value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="e.g. 12.5" required />
          </label>
          <label style={{ width: 90 }}>
            Unit
            <input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="kg, g, %…" required />
          </label>
          <label style={{ width: 90 }}>
            % (optional)
            <input value={percentage} onChange={(e) => setPercentage(e.target.value)} placeholder="e.g. 10" />
          </label>
          <button type="submit" disabled={submitting}>{submitting ? "Adding…" : "Add line"}</button>
        </form>
      ) : null}
    </div>
  );
}
