-- Allow equipment master records to be deleted without breaking historical service sheets.
-- Preserve RCI tag inside the equipment_info snapshot, drop NOT NULL on equipment_id,
-- change the foreign key to ON DELETE SET NULL, and index equipment_id for fast deletes.

update public.machine_inspection_sheet_rows sr
set equipment_info = sr.equipment_info || jsonb_build_object('rciTag', coalesce(e.rci_tag, ''))
from public.machine_inspection_equipments e
where sr.equipment_id = e.id
  and not (sr.equipment_info ? 'rciTag');

alter table public.machine_inspection_sheet_rows
  alter column equipment_id drop not null;

alter table public.machine_inspection_sheet_rows
  drop constraint if exists machine_inspection_sheet_rows_equipment_id_fkey,
  add constraint machine_inspection_sheet_rows_equipment_id_fkey
    foreign key (equipment_id)
    references public.machine_inspection_equipments (id)
    on delete set null;

create index if not exists machine_inspection_sheet_rows_equipment_id_idx
  on public.machine_inspection_sheet_rows (equipment_id);
