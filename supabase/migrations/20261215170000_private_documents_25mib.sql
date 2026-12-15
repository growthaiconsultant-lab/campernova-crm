-- Solo el bucket privado. Conservar políticas y objetos, y parar si hay deriva.
do $$
begin
  update storage.buckets
  set file_size_limit = 26214400,
      allowed_mime_types = array(select distinct unnest(allowed_mime_types || array['image/heic','image/heif']::text[]))
  where id = 'vehicle-documents' and not public
    and file_size_limit in (10485760, 26214400)
    and allowed_mime_types @> array['application/pdf','image/jpeg']::text[];
  if not found then raise exception 'DOC-25 unexpected private bucket'; end if;
end $$;
