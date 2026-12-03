"""+18 titles: progress, Mi lista and downloads hidden while +18 is off

Revision ID: 0016
Revises: 0015
Create Date: 2026-12-03

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

from app.adult import adult_id_prefixes, is_adult_title

revision: str = "0016"
down_revision: Union[str, None] = "0015"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLES = ("watch_progress", "library_items", "debrid_downloads")


def upgrade() -> None:
    for table in TABLES:
        op.add_column(table, sa.Column("adult", sa.Boolean(), nullable=False, server_default=sa.false()))

    # What was already seen through +18 addons.
    bind = op.get_bind()
    addons: dict[int, list] = {}
    for profile_id, manifest, adult in bind.execute(sa.text("SELECT profile_id, manifest, adult FROM profile_addons")):
        addons.setdefault(profile_id, []).append((manifest, adult))
    prefixes = {pid: adult_id_prefixes(items) for pid, items in addons.items()}
    for table in TABLES:
        rows = bind.execute(sa.text(f"SELECT id, profile_id, meta_id, name FROM {table}")).all()
        ids = [r.id for r in rows if is_adult_title(r.meta_id, r.name, prefixes.get(r.profile_id, set()))]
        if ids:
            bind.execute(sa.text(f"UPDATE {table} SET adult = true WHERE id = ANY(:ids)"), {"ids": ids})


def downgrade() -> None:
    for table in TABLES:
        op.drop_column(table, "adult")
