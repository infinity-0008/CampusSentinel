# CampusSentinel

[Week 1 validation and remaining work](docs/day-7.md) · [Local connectivity setup](docs/foundation.md)

The Week 1 demo includes mock account activation, role-based React views and
read-only records APIs. The AI and guardian features below are planned.
Use synthetic data only.

**AI-Powered Student Risk Investigator & Campus Administration Assistant**

[![MCP](https://img.shields.io/badge/Protocol-Model%20Context%20Protocol-blue?style=flat-square)](https://modelcontextprotocol.io)
[![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?style=flat-square&logo=python&logoColor=white)](https://www.python.org/)
[![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow?style=flat-square)](#license)

CampusSentinel is a multi-agent institutional assistant built on the **Model Context Protocol (MCP)**. It unifies fragmented college records—attendance, fee ledgers, academic performance, institutional policies, and event schedules—to detect at-risk students with verifiable evidence and assist staff with routine administration under human-in-the-loop governance.

---

## Problem Statement

In most academic institutions, attendance logs, fee statuses, exam scores, and event calendars reside in isolated systems or spreadsheets. Staff must manually cross-reference records to identify struggling students or coordinate operations, resulting in:

- **Delayed interventions** when attendance drops or pending dues impact academic standing.
- **Unverifiable decisions** lacking explicit policy or record citations.
- **Scheduling conflicts and missed follow-ups** across venues, meetings, and notices.

CampusSentinel connects these data silos through domain-isolated **FastMCP** servers orchestrated by **LangGraph** agents, enforced with role-based access control (RBAC), human approval gates, and complete audit logging.

---

## Planned capabilities

- **Evidence-Based Student Risk Investigation:** Correlates attendance trends, fee balances, and academic metrics against institutional thresholds, surfacing supporting record citations for every alert.
- **Policy-Grounded Reasoning (RAG):** Performs semantic retrieval over college handbooks, scholarship criteria, attendance rules, and academic regulations using **ChromaDB**.
- **Event Planning & Venue Verification:** Validates venue availability, budget limits, and schedule conflicts prior to finalizing event proposals.
- **Meeting Scheduling & Task Delegation:** Coordinates calendars, assigns action items, and drafts structured agendas.
- **Evidence-Based Award Shortlisting:** Evaluates student eligibility objectively using verified academic, attendance, and policy data.
- **Role-Based Portals & Proactive Alerts:** Dedicated interfaces for Administrators, Teachers, Students, and Guardians, paired with automated alerts for newly flagged at-risk students and overdue tasks.

---

## Target architecture

CampusSentinel follows a **modular hybrid architecture** that decouples web security, multi-agent orchestration, and standardized MCP data access:

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                        Frontend (React + Vite + Tailwind)               │
│        Admin Dashboard • Teacher View • Student & Guardian Portals      │
└────────────────────────────────────┬────────────────────────────────────┘
                                     │ REST API + JWT / RBAC
┌────────────────────────────────────▼────────────────────────────────────┐
│                    Application Gateway (Node.js + Express)              │
│     Authentication • Authorization • Human Approval Queue • Audit Logs  │
└────────────────────────────────────┬────────────────────────────────────┘
                                     │
┌────────────────────────────────────▼────────────────────────────────────┐
│                  Multi-Agent Orchestrator (Python + LangGraph)          │
│   ┌──────────────┐   ┌──────────────┐   ┌──────────────┐   ┌──────────┐ │
│   │Planner Agent │──▶│  Data Agent  │──▶│Verifier Agent│──▶│Comm Agent│ │
│   └──────────────┘   └──────┬───────┘   └──────────────┘   └────┬─────┘ │
└─────────────────────────────┼───────────────────────────────────┼───────┘
                              │ MCP (FastMCP)                     │ External APIs
         ┌────────────────────┼────────────────────┐              ├──▶ Gmail API
         ▼                    ▼                    ▼              └──▶ Google Calendar
┌─────────────────┐  ┌─────────────────┐  ┌─────────────────┐
│ Student & Acad  │  │   Fees & Admin  │  │  Policy RAG     │
│   MCP Servers   │  │   MCP Servers   │  │   (ChromaDB)    │
└────────┬────────┘  └────────┬────────┘  └─────────────────┘
         └──────────┬─────────┘
                    ▼
           ┌─────────────────┐
           │     MongoDB     │
           └─────────────────┘
```

## Implementation notes

[Week 1 decisions and synthetic database setup](docs/week-one.md)

[Day 3 authentication and CI](docs/day-3.md)

[Day 4 MCP tools and access rules](docs/day-4.md)

[Day 5 records API, cache and audit contract](docs/day-5.md)

[Day 6 React portal and development tools](docs/day-6.md)
