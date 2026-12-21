-- DDL aditivo y atómico. Abortar ante contención prolongada sin modificar expedientes.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = public;

-- AlterTable
ALTER TABLE "seller_leads" ADD COLUMN     "merge_details" JSONB,
ADD COLUMN     "merged_into_id" TEXT;

-- CreateIndex
CREATE INDEX "seller_leads_merged_into_id_idx" ON "seller_leads"("merged_into_id");

-- AddForeignKey
ALTER TABLE "seller_leads" ADD CONSTRAINT "seller_leads_merged_into_id_fkey" FOREIGN KEY ("merged_into_id") REFERENCES "seller_leads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- El archivo vinculado no puede reactivarse con el desarchivado ordinario.
ALTER TABLE "seller_leads" ADD CONSTRAINT "seller_merge_archive_check" CHECK (
  ("merged_into_id" IS NULL AND "merge_details" IS NULL) OR
  ("merged_into_id" IS NOT NULL AND "merged_into_id" <> "id"
   AND "archived_at" IS NOT NULL AND "archive_reason" IS NOT DISTINCT FROM 'POSIBLE_DUPLICADO'
   AND "merge_details" IS NOT NULL AND jsonb_typeof("merge_details") = 'object')
);

-- Una pestaña antigua no debe sobrescribir el original ni ponerlo de nuevo a la venta.
CREATE FUNCTION "protect_merged_seller"() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF OLD.merged_into_id IS NOT NULL THEN
    RAISE EXCEPTION 'Ficha fusionada' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "protect_merged_seller" BEFORE UPDATE ON "seller_leads"
FOR EACH ROW EXECUTE FUNCTION "protect_merged_seller"();

CREATE FUNCTION "protect_merged_vehicle"() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public."seller_leads" WHERE id IN (OLD.seller_lead_id, NEW.seller_lead_id)
             AND merged_into_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Vehículo fusionado' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "protect_merged_vehicle" BEFORE UPDATE ON "vehicles"
FOR EACH ROW EXECUTE FUNCTION "protect_merged_vehicle"();

COMMIT;
