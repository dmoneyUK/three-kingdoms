import { publicStageCoordinateSpaceForTable } from "../../../public-stage-layout-context";
import { fixedPublicStationaryLane } from "../../../public-upper-anchor";

export type TablePoint = { x: number; y: number };

export function centerRelativeToTable(table: HTMLElement, element: HTMLElement): TablePoint {
  const tableRect = table.getBoundingClientRect();
  const rect = element.getBoundingClientRect();
  return { x: rect.left + rect.width / 2 - tableRect.left, y: rect.top + rect.height / 2 - tableRect.top };
}

export function findAnchor(root: ParentNode, attribute: string, value: string): HTMLElement | null {
  const dataKey = attribute.slice(5).replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
  return Array.from(root.querySelectorAll<HTMLElement>(`[${attribute}]`)).find((element) => element.dataset[dataKey] === value) ?? null;
}

export function findEquipmentSlotAnchor(root: ParentNode, ownerId: string, slot: string): HTMLElement | null {
  return Array.from(root.querySelectorAll<HTMLElement>("[data-player-equipment-slot-owner][data-slot]"))
    .find((element) => element.dataset.playerEquipmentSlotOwner === ownerId && element.dataset.slot === slot) ?? null;
}

export function publicResultNominalCenter(table: HTMLElement) {
  const coordinates = publicStageCoordinateSpaceForTable(table);
  const lane = coordinates ? fixedPublicStationaryLane(table, coordinates) : null;
  return lane ? { centerX: lane.centerX, centerY: lane.centerY } : null;
}
