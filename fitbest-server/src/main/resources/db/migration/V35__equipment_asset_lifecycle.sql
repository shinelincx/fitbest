CREATE TABLE asset_model_specs (
    model_id uuid PRIMARY KEY REFERENCES machine_models(id),
    prefix varchar(32) NOT NULL UNIQUE, template text NOT NULL DEFAULT '{model}-{year}-{seq}',
    digits int NOT NULL CHECK (digits BETWEEN 1 AND 12), warranty_months int NOT NULL CHECK (warranty_months BETWEEN 0 AND 240),
    parameters jsonb NOT NULL, attachments jsonb NOT NULL DEFAULT '[]'
);
CREATE TABLE asset_serial_counters (
    prefix text NOT NULL, production_year int NOT NULL, last_no bigint NOT NULL, PRIMARY KEY(prefix,production_year)
);
CREATE TABLE asset_warehouses (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), factory_id uuid NOT NULL REFERENCES orgs(id),
    name text NOT NULL, UNIQUE(factory_id,name)
);
CREATE TABLE asset_warehouse_staff (
    warehouse_id uuid REFERENCES asset_warehouses(id), admin_id uuid REFERENCES admin_users(id),
    PRIMARY KEY(warehouse_id,admin_id)
);
CREATE TABLE asset_production_staff (
    factory_id uuid REFERENCES orgs(id), admin_id uuid REFERENCES admin_users(id), PRIMARY KEY(factory_id,admin_id)
);
CREATE TABLE asset_dealers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), factory_id uuid NOT NULL REFERENCES orgs(id), name text NOT NULL,
    region text NOT NULL, tier text NOT NULL, qualification text NOT NULL, credit_limit numeric NOT NULL CHECK (credit_limit>=0),
    term_days int NOT NULL CHECK(term_days>=0), over_limit boolean, overdue boolean, risk_date date, risk_source text,
    UNIQUE(factory_id,name)
);
CREATE TABLE asset_dealer_staff (
    dealer_id uuid REFERENCES asset_dealers(id), admin_id uuid REFERENCES admin_users(id),
    dispatcher boolean NOT NULL DEFAULT false,
    PRIMARY KEY(dealer_id,admin_id)
);
CREATE TABLE asset_dealer_stores (
    dealer_id uuid REFERENCES asset_dealers(id), gym_id uuid REFERENCES gyms(id), PRIMARY KEY(dealer_id,gym_id)
);
CREATE TABLE asset_units (
    machine_id uuid PRIMARY KEY REFERENCES machines(id), factory_id uuid NOT NULL REFERENCES orgs(id),
    production_date date, batch text, stage text NOT NULL CHECK(stage IN
        ('coded','voided','stored','shipped','rejected','received','installed','booked','enabled','legacy','returned')),
    warehouse_id uuid REFERENCES asset_warehouses(id), dealer_id uuid REFERENCES asset_dealers(id), gym_id uuid REFERENCES gyms(id),
    inbound_date date, outbound_date date, sale_date date, received_date date, installed_date date, booked_date date,
    warranty_months int, warranty_end date, enabled_date date, area text, position text, responsible text,
    frequency text NOT NULL DEFAULT '普通', resume_after_repair boolean NOT NULL DEFAULT false, meter_count bigint, meter_minutes bigint,
    start_count bigint, start_minutes bigint
);
CREATE INDEX asset_units_scope ON asset_units(factory_id,dealer_id,gym_id);
CREATE TABLE asset_requests (
    actor_id uuid NOT NULL REFERENCES admin_users(id), key uuid NOT NULL, action text NOT NULL, payload jsonb NOT NULL,
    result jsonb, PRIMARY KEY(actor_id,key)
);
CREATE TABLE asset_movements (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), warehouse_id uuid NOT NULL REFERENCES asset_warehouses(id),
    dealer_id uuid REFERENCES asset_dealers(id), kind text NOT NULL, business_date date NOT NULL, batch text,
    actor_id uuid REFERENCES admin_users(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE asset_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, machine_id uuid NOT NULL REFERENCES machines(id),
    action text NOT NULL, actor_id uuid REFERENCES admin_users(id), movement_id uuid REFERENCES asset_movements(id),
    detail jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX asset_events_machine ON asset_events(machine_id,id);
CREATE TABLE asset_plans (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), dealer_id uuid NOT NULL REFERENCES asset_dealers(id),
    name text NOT NULL, machine_type text NOT NULL, frequency text NOT NULL, days int CHECK(days>0),
    runs bigint CHECK(runs>0), minutes bigint CHECK(minutes>0), items jsonb NOT NULL,
    CHECK(num_nonnulls(days,runs,minutes)>0)
);
CREATE TABLE asset_work (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), machine_id uuid NOT NULL REFERENCES machines(id),
    dealer_id uuid NOT NULL REFERENCES asset_dealers(id), plan_id uuid REFERENCES asset_plans(id),
    kind text NOT NULL CHECK(kind IN ('maintenance','repair','return')), status text NOT NULL,
    technician uuid REFERENCES admin_users(id), stopped boolean NOT NULL DEFAULT false,
    warranty text, description text NOT NULL, media jsonb NOT NULL DEFAULT '[]', checklist jsonb NOT NULL DEFAULT '[]',
    completion jsonb, replacement_id uuid REFERENCES machines(id), created_at timestamptz NOT NULL DEFAULT now(),
    opened_count bigint, opened_minutes bigint, closed_date date, closed_count bigint, closed_minutes bigint,
    previous_work uuid REFERENCES asset_work(id)
);
CREATE UNIQUE INDEX asset_one_open_plan ON asset_work(machine_id,plan_id) WHERE plan_id IS NOT NULL AND status<>'closed';
CREATE UNIQUE INDEX asset_one_work_per_cycle ON asset_work(machine_id,plan_id,coalesce(previous_work,'00000000-0000-0000-0000-000000000000'::uuid)) WHERE plan_id IS NOT NULL;
CREATE INDEX asset_work_unit ON asset_work(machine_id,created_at);
CREATE TABLE asset_visit_conflicts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), work_id uuid NOT NULL REFERENCES asset_work(id),
    technician uuid NOT NULL REFERENCES admin_users(id), evidence jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(), resolution text, resolved_by uuid REFERENCES admin_users(id)
);
CREATE TABLE asset_parts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), dealer_id uuid NOT NULL REFERENCES asset_dealers(id),
    sku text NOT NULL, name text NOT NULL, stock int NOT NULL DEFAULT 0 CHECK(stock>=0), UNIQUE(dealer_id,sku)
);
CREATE TABLE asset_part_moves (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, part_id uuid NOT NULL REFERENCES asset_parts(id),
    work_id uuid REFERENCES asset_work(id), actor_id uuid NOT NULL REFERENCES admin_users(id),
    kind text NOT NULL CHECK(kind IN ('opening','stockin','issue','use','return')), quantity int NOT NULL CHECK(quantity>0),
    position text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE asset_media (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), uploaded_by uuid NOT NULL REFERENCES admin_users(id),
    machine_id uuid REFERENCES machines(id), model_id uuid REFERENCES machine_models(id),
    name text NOT NULL, mime text NOT NULL, bytes bytea NOT NULL, CHECK(num_nonnulls(machine_id,model_id)=1)
);
