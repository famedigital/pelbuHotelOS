# M06–M12 — Production batch

**Status:** PRODUCTION 2026-11-14  
**Migration:** `0020_agency_trip_graph`

| Module | Ship |
|--------|------|
| M06 | `agency_trip_stays` · `stay.create` · `stay.placeHold` → `createReservationPersist` + `bookings.agent_id` |
| M07 | `agency_trip_staff` · `staff.assign` |
| M08 | `agency_trip_budget_lines` · upsert/list/setSell + `tripMargin` |
| M09 | `agency_trip_documents` · `buildItineraryHtml` generate |
| M10 | `agency_share_links` · issue/revoke/list + public `GET /v1/agency/share/:token` |
| M11 | Guide/Driver companions note `/trip-share/:token` |
| M12 | `/portals` four doors |

Domain unit: **25** agency tests pass (incl. itinerary HTML escape).
