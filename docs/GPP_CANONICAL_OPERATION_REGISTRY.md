# ADR-007 Exact Operation Registry — part 1: admission and response submission

**ARCHIVED / HISTORICAL REVIEW INPUT / NOT IMPLEMENTATION AUTHORITY.** 原 GPP v0.6–v0.8 SQL、guard、operation registry 草案已被 F1 Architect 合同及 ADR-007 §§10–14 的裁决取代；不得从本文件释放任务、复制旧 DDL/SQL 或重跑已完成 Proof。此前 SQLite reference-model PASS 已撤回（UNVERIFIED），不是实际 Worker/D1/DO 证据。

- [完整原始草案与全部章节 @0d208a7d](https://github.com/dmoneyUK/three-kingdoms/blob/0d208a7d136be7444756fd9bc7473f0f7cbccccb/docs/GPP_CANONICAL_OPERATION_REGISTRY.md)：仅用于历史来源、对照及审计。
- 现行共享架构与证明裁决：[ADR-007](GPP_READ_WRITE_ARCHITECTURE.md)，依赖映射：[Matrix](GPP_WRITER_PROJECTION_MATRIX.md)。
- 当前详细技术合同：[F1 Foundation Contract @d582dab6](https://github.com/dmoneyUK/three-kingdoms/blob/d582dab673a1a26bce2d43452f2b22e26dd47f26/docs/AI_PLAYER_F1_FOUNDATION_CONTRACT.md)、[F1.12 master](https://github.com/dmoneyUK/three-kingdoms/blob/d582dab673a1a26bce2d43452f2b22e26dd47f26/docs/AI_PLAYER_DESIGN.md) 及其后续有效修订；正式迁移以实际 accepted source、Owner 授权和正常 CI/CD 为准。实际 FND-PROOF-01 accepted 只覆盖有界本地机制，不等于 WRITER_COMPLETE 或激活。
