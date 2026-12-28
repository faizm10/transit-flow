"use client";

import { useState } from "react";
import { useUnsaved } from "@/components/map/shellContext";
import { MapPin, Train, Bus, ArrowLeftRight, Plus, Pencil, Trash2, X } from "lucide-react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { IconButton } from "@astryxdesign/core/IconButton";
import { List, ListItem } from "@astryxdesign/core/List";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { CustomStation } from "@/lib/gtfs";

interface StationsPanelProps {
  stations: CustomStation[];
  onSaveStation: (station: Omit<CustomStation, "id" | "createdAt"> & { id?: string }) => void;
  onDeleteStation: (id: string) => void;
  onStartPinMode: (cb: (lat: number, lon: number) => void) => void;
  onStopPinMode: () => void;
}

const TYPE_ICONS = {
  train: Train,
  bus: Bus,
  mixed: ArrowLeftRight,
} as const;

const TYPE_OPTIONS = [
  { value: "train", label: "Train" },
  { value: "bus", label: "Bus" },
  { value: "mixed", label: "Interchange" },
];

function stationCode(name: string): string {
  const words = name.trim().split(/\s+/);
  if (words.length === 1) return name.slice(0, 4).toUpperCase();
  return words
    .map((w) => w[0])
    .join("")
    .slice(0, 4)
    .toUpperCase();
}

export default function StationsPanel({
  stations,
  onSaveStation,
  onDeleteStation,
  onStartPinMode,
  onStopPinMode,
}: StationsPanelProps) {
  const [placingMode, setPlacingMode] = useState(false);
  const [pendingStation, setPendingStation] = useState<{ lat: number; lon: number } | null>(null);
  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState<CustomStation["type"]>("train");
  const [newCode, setNewCode] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editCode, setEditCode] = useState("");
  const [editType, setEditType] = useState<CustomStation["type"]>("train");
  useUnsaved("stations", pendingStation !== null || editingId !== null);

  function startPlacing() {
    setPlacingMode(true);
    onStartPinMode((lat, lon) => {
      setPendingStation({ lat, lon });
      setNewName("");
      setNewCode("");
      setNewType("train");
      onStopPinMode();
      setPlacingMode(false);
    });
  }

  function cancelPlacing() {
    setPlacingMode(false);
    onStopPinMode();
  }

  function savePending() {
    if (!pendingStation || !newName.trim()) return;
    onSaveStation({
      name: newName.trim(),
      lat: pendingStation.lat,
      lon: pendingStation.lon,
      type: newType,
      code: (newCode.trim() || stationCode(newName)).toUpperCase(),
    });
    setPendingStation(null);
    setNewName("");
  }

  function startEditing(station: CustomStation) {
    setEditingId(station.id);
    setEditName(station.name);
    setEditCode(station.code ?? "");
    setEditType(station.type);
  }

  function saveEdit(station: CustomStation) {
    if (!editName.trim()) return;
    onSaveStation({
      id: station.id,
      name: editName.trim(),
      lat: station.lat,
      lon: station.lon,
      type: editType,
      code: (editCode.trim() || stationCode(editName)).toUpperCase(),
    });
    setEditingId(null);
  }

  return (
    <div className="flex flex-col gap-3 px-4 py-3">
      <header className="flex items-center justify-between gap-2">
        <h2 className="text-base font-medium">Custom stations</h2>
        <Button
          label={placingMode ? "Cancel placement" : "New station"}
          icon={placingMode ? <X aria-hidden /> : <Plus aria-hidden />}
          variant={placingMode ? "secondary" : "primary"}
          size="sm"
          onClick={placingMode ? cancelPlacing : startPlacing}
          isDisabled={pendingStation !== null}
        />
      </header>

      {placingMode && !pendingStation && (
        <Banner status="info" title="Click on the map to place the station" />
      )}

      {pendingStation && (
        <StationForm
          name={newName}
          code={newCode}
          type={newType}
          coordinates={`${pendingStation.lat.toFixed(4)}, ${pendingStation.lon.toFixed(4)}`}
          saveLabel="Save station"
          onNameChange={(name) => {
            setNewName(name);
            if (!newCode) setNewCode(stationCode(name));
          }}
          onCodeChange={setNewCode}
          onTypeChange={setNewType}
          onSave={savePending}
          onCancel={() => { setPendingStation(null); setNewName(""); setNewCode(""); }}
        />
      )}

      {stations.length === 0 && !pendingStation && !placingMode && (
        <EmptyState
          title="No custom stations yet"
          description="Place a station on the map to reuse it in routes and extensions."
          icon={<MapPin aria-hidden />}
        />
      )}

      {stations.length > 0 && (
        <List aria-label="Saved stations" density="compact" hasDividers>
          {stations.map((station) => {
            const Icon = TYPE_ICONS[station.type];
            if (editingId === station.id) {
              return (
                <li key={station.id} className="list-none py-1">
                  <StationForm
                    name={editName}
                    code={editCode}
                    type={editType}
                    saveLabel="Save changes"
                    onNameChange={setEditName}
                    onCodeChange={setEditCode}
                    onTypeChange={setEditType}
                    onSave={() => saveEdit(station)}
                    onCancel={() => setEditingId(null)}
                  />
                </li>
              );
            }

            return (
              <ListItem
                key={station.id}
                label={station.name}
                description={[station.code, `${station.lat.toFixed(3)}, ${station.lon.toFixed(3)}`].filter(Boolean).join(" · ")}
                startContent={<Icon className="size-4" aria-hidden />}
                endContent={
                  <div className="flex items-center gap-1">
                    <IconButton
                      label={`Edit ${station.name}`}
                      icon={<Pencil aria-hidden />}
                      variant="ghost"
                      size="sm"
                      onClick={() => startEditing(station)}
                    />
                    <IconButton
                      label={`Delete ${station.name}`}
                      icon={<Trash2 aria-hidden />}
                      variant="ghost"
                      size="sm"
                      onClick={() => onDeleteStation(station.id)}
                    />
                  </div>
                }
              />
            );
          })}
        </List>
      )}
    </div>
  );
}

function StationForm({
  name,
  code,
  type,
  coordinates,
  saveLabel,
  onNameChange,
  onCodeChange,
  onTypeChange,
  onSave,
  onCancel,
}: {
  name: string;
  code: string;
  type: CustomStation["type"];
  coordinates?: string;
  saveLabel: string;
  onNameChange: (name: string) => void;
  onCodeChange: (code: string) => void;
  onTypeChange: (type: CustomStation["type"]) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); onSave(); }}>
        {coordinates && <p className="text-xs text-muted-foreground">{coordinates}</p>}
        <TextInput label="Station name" value={name} onChange={onNameChange} width="100%" hasAutoFocus />
        <div className="grid grid-cols-[5rem_minmax(0,1fr)] gap-2">
          <TextInput
            label="Code"
            value={code}
            onChange={(value) => onCodeChange(value.toUpperCase().slice(0, 4))}
            width="100%"
          />
          <Selector
            label="Station type"
            options={TYPE_OPTIONS}
            value={type}
            onChange={(value) => onTypeChange(value as CustomStation["type"])}
            width="100%"
          />
        </div>
        <div className="flex justify-end gap-2">
          <Button label="Cancel" variant="ghost" size="sm" onClick={onCancel} />
          <Button label={saveLabel} type="submit" variant="primary" size="sm" isDisabled={!name.trim()} />
        </div>
    </form>
  );
}
