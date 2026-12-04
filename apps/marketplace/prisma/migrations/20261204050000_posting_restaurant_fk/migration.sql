-- A posting always has a public face: restaurant_public is a local read model (same schema), so a real FK.
ALTER TABLE "posting" ADD CONSTRAINT "posting_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurant_public"("restaurant_id") ON DELETE RESTRICT ON UPDATE CASCADE;
