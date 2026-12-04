"use client";

import type { ComponentProps } from "react";
import { PublicActivityChip } from "../../public-activity-chip";
import {
  PublicCardDisplay,
  PublicDiscardAnnouncementLayer,
  PublicInteractionAnnouncementLayer,
  PublicSkillEventAnnouncementLayer,
} from "../../public-card-display";
import { PublicDrawJourneyView } from "../../presentation/journeys/public-draw-journey-view";

export type PublicStageViewProps = {
  cardDisplay: ComponentProps<typeof PublicCardDisplay>;
  discardAnnouncement: ComponentProps<typeof PublicDiscardAnnouncementLayer> | null;
  interactionAnnouncement: ComponentProps<typeof PublicInteractionAnnouncementLayer> | null;
  skillAnnouncement: ComponentProps<typeof PublicSkillEventAnnouncementLayer> | null;
  activityChip: ComponentProps<typeof PublicActivityChip> | null;
  drawJourney?: ComponentProps<typeof PublicDrawJourneyView> | null;
};

/** Renders the existing public presentation layers without adding a DOM boundary. */
export function PublicStageView({
  cardDisplay,
  discardAnnouncement,
  interactionAnnouncement,
  skillAnnouncement,
  activityChip,
  drawJourney,
}: PublicStageViewProps) {
  return <>
    <PublicCardDisplay {...cardDisplay} />
    {discardAnnouncement && <PublicDiscardAnnouncementLayer {...discardAnnouncement} />}
    {interactionAnnouncement && <PublicInteractionAnnouncementLayer {...interactionAnnouncement} />}
    {skillAnnouncement && <PublicSkillEventAnnouncementLayer {...skillAnnouncement} />}
    {activityChip && <PublicActivityChip {...activityChip} />}
    {drawJourney && <PublicDrawJourneyView key={JSON.stringify([
      drawJourney.candidate.scope.roomCode, drawJourney.candidate.scope.viewerId,
      drawJourney.candidate.scope.sessionEpoch, drawJourney.candidate.scope.turnEpoch,
      drawJourney.candidate.eventId,
    ])} {...drawJourney} />}
  </>;
}
