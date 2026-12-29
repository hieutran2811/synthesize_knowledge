create table if not exists shedlock(name varchar(64) primary key, lock_until timestamp(3) not null, locked_at timestamp(3) not null, locked_by varchar(255) not null);
create table if not exists runs(id bigint auto_increment primary key, instance varchar(20), sec bigint);
