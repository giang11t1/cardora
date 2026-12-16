-- Existing manually managed guests remain approved and retain their data.
alter table public.invitation_guests
  add column source text not null default 'manual'
    check (source in ('manual', 'public_rsvp', 'personalized_rsvp')),
  add column approval_status text not null default 'approved'
    check (approval_status in ('pending', 'approved'));

create index invitation_guests_source_idx
  on public.invitation_guests (invitation_id, source, approval_status);
