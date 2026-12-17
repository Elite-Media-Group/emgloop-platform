CREATE TABLE IF NOT EXISTS loop_center.document_links (
 id uuid primary key, firm text not null references loop_center.firms(id), actor text not null,
 label text not null,url text not null,created timestamptz not null default now(), retired timestamptz
);
