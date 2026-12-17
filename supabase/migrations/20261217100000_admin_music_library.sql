create table public.music_library_tracks (
  id text primary key check (id ~ '^(demo:[a-z0-9-]+|library:[0-9a-f-]{36})$'),
  title text not null check (length(title) between 1 and 120),
  artist text not null check (length(artist) between 1 and 120),
  category text not null,
  duration double precision not null default 0 check (duration >= 0 and duration <= 86400),
  object_path text,
  builtin_path text check (builtin_path is null or builtin_path = 'ngay-chung-doi.wav'),
  active boolean not null default false,
  rights_confirmed_at timestamptz,
  rights_confirmed_by uuid references auth.users(id) on delete set null,
  rights_notes text not null default '',
  updated_at timestamptz not null default now(),
  check (not active or (rights_confirmed_at is not null and (object_path is not null or builtin_path is not null)))
);
alter table public.music_library_tracks enable row level security;
revoke all on public.music_library_tracks from anon, authenticated;
grant select, insert, update on public.music_library_tracks to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('music-library', 'music-library', false, 15728640, array['audio/mpeg','audio/wav','audio/ogg','audio/mp4'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

insert into public.music_library_tracks (id, title, artist, category, duration)
values
 ('demo:beautiful-in-white', 'Beautiful In White', 'Tệp nhạc được cung cấp', 'Luxury Wedding', 226.612245),
 ('demo:i-do', 'I Do', 'Tệp nhạc được cung cấp', 'Romantic Piano', 203.154286),
 ('demo:cham-em-mot-doi', 'Chạm em một đời', 'Tệp nhạc được cung cấp', 'Vietnamese Wedding', 202.266122),
 ('demo:love-paradise', 'Love Paradise', 'Tệp nhạc được cung cấp', 'Cinematic', 196.284082),
 ('demo:ngay-dau-tien', 'Ngày đầu tiên', 'Tệp nhạc được cung cấp', 'Happy Wedding', 208.968),
 ('demo:ta-la-cua-nhau', 'Ta là của nhau', 'Tệp nhạc được cung cấp', 'Acoustic Love', 179.356735),
 ('demo:when-you-tell-me', 'When You Tell Me That You Love Me', 'Tệp nhạc được cung cấp', 'Soft Piano', 238.152313);

insert into public.music_library_tracks (id, title, artist, category, duration, builtin_path, active, rights_confirmed_at, rights_notes)
values ('demo:ngay-chung-doi', 'Ngày chung đôi · Nhạc thử nghiệm', 'Cardora · Hòa tấu tổng hợp',
 'Romantic Piano', 26, 'ngay-chung-doi.wav', true, now(), 'Generated original CC0 test instrumental; see public/music/demo/LICENSE.txt.');
