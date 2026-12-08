-- T1820: the sidebar's "Cubrir turnos" opens the suggestions page (/fill-gaps/<id>), not the open-shifts list.
-- Data only: the row keeps its id, label and icon; the old code keeps reading the same table.
UPDATE "nav_link"
SET "href" = '/fill-gaps/{restaurantId}'
WHERE "id" = 'owner-fill-gaps' AND "href" = '/schedule/{restaurantId}/gaps';
