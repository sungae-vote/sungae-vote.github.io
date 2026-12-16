-- ============================================================================
--  성애원 아동자치회 문서 보관함 · 로그인 없이 누구나 사용 (2026-12-16)
--  Supabase 프로젝트: doc-manager-cloud (cscpxqyvtdypttyrlfrz)
--  · hub_* 표 8개와 hub-files 버킷에 한해 anon · authenticated 모두에게
--    SELECT · INSERT · UPDATE · DELETE 를 연다.
--  · dm_* / council_documents / vote_* 표와 dm-files / vote-posters 버킷은
--    건드리지 않는다.
--  · 여러 번 실행해도 안전(idempotent).
-- ============================================================================

do $$
declare
  t text;
begin
  foreach t in array array[
    'hub_profiles', 'hub_folders', 'hub_documents', 'hub_doc_versions',
    'hub_approvals', 'hub_attachments', 'hub_invites', 'hub_settings'
  ] loop
    execute format('drop policy if exists hub_open_all on public.%I', t);
    execute format(
      'create policy hub_open_all on public.%I for all to anon, authenticated using (true) with check (true)',
      t);
  end loop;
end $$;

-- anon 롤에도 표 권한을 보장한다 (프로젝트 기본값에 기대지 않고 명시)
grant select, insert, update, delete on
  public.hub_profiles, public.hub_folders, public.hub_documents, public.hub_doc_versions,
  public.hub_approvals, public.hub_attachments, public.hub_invites, public.hub_settings
  to anon;

-- Storage: hub-files 버킷만 anon 도 읽기 · 올리기 · 수정 · 삭제
drop policy if exists hub_files_read on storage.objects;
create policy hub_files_read on storage.objects for select to anon, authenticated
  using (bucket_id = 'hub-files');
drop policy if exists hub_files_insert on storage.objects;
create policy hub_files_insert on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'hub-files');
drop policy if exists hub_files_update on storage.objects;
create policy hub_files_update on storage.objects for update to anon, authenticated
  using (bucket_id = 'hub-files') with check (bucket_id = 'hub-files');
drop policy if exists hub_files_delete on storage.objects;
create policy hub_files_delete on storage.objects for delete to anon, authenticated
  using (bucket_id = 'hub-files');

notify pgrst, 'reload schema';
