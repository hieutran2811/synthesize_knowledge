create table if not exists orders(id bigint auto_increment primary key, note varchar(50));
create table if not exists outbox(id bigint auto_increment primary key, topic varchar(50), payload varchar(50), sent_at timestamp);
create table if not exists ledger(id bigint auto_increment primary key, msg_key varchar(50));
create table if not exists processed(msg_key varchar(50) primary key);
