"use client";

import { MemberAvatar } from "@/components/member-avatar";

import { useMemo, useState } from "react";
import { ChevronDown, Crown, BriefcaseBusiness } from "lucide-react";
import dynamic from "next/dynamic";
const MemberProfileModal = dynamic(() =>
  import("@/components/member-profile-modal").then(
    (module) => module.MemberProfileModal,
  ),
);
import type { Member } from "@/lib/types";

interface OrganogramSectionProps {
  members: Member[];
}

interface LeadershipMember {
  member: Member;
  role: string;
}

interface NodeGroup {
  title: string;
  members: LeadershipMember[];
}

interface OrganogramNode {
  id: string;
  name: string;
  type: "corp" | "diretoria";
  groups: NodeGroup[];
  effectiveMembers: Member[];
}

const CARD_STYLES = [
  "from-[#25103a] via-[#16111f] to-[#09111f]",
  "from-[#12263f] via-[#121220] to-[#17101f]",
  "from-[#2f1824] via-[#151220] to-[#0d171b]",
  "from-[#28161a] via-[#11141e] to-[#141012]",
];

function normalizeStatus(status?: string | null) {
  return status?.trim().toLowerCase() ?? "";
}

function sortByName(a: Member, b: Member) {
  return a.nome.localeCompare(b.nome, "pt-BR");
}

function roleLabel(status?: string | null) {
  const normalized = normalizeStatus(status);

  if (normalized === "presidente") {
    return "Presidente";
  }

  if (normalized === "vice-presidente") {
    return "Vice-presidente";
  }

  if (normalized === "diretora") return "Diretora";
  if (normalized === "diretor") {
    return "Diretor";
  }

  return "Membro efetivo";
}

function MemberPill({
  member,
  role,
  accent = "default",
  onClick,
}: {
  member: Member;
  role: string;
  accent?: "default" | "institutional";
  onClick?: () => void;
}) {
  const isPresidencyRole = role.toLowerCase().includes("presidente");

  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full min-w-0 rounded-xl border [overflow-wrap:anywhere] ${
        accent === "institutional"
          ? "border-amber-300/20 bg-[linear-gradient(180deg,rgba(251,191,36,0.12),rgba(255,255,255,0.04))]"
          : "border-white/10 bg-black/20"
      } ${isPresidencyRole ? "p-3 md:p-4" : "p-4"} ${
        onClick
          ? "text-left transition-transform hover:-translate-y-0.5"
          : "text-left"
      }`}
    >
      <div className="flex gap-3 items-start">
        <MemberAvatar
          member={member}
          className="size-10 shrink-0"
          sizes="40px"
        />
        <div className="min-w-0">
          <p className="text-xs font-medium text-violet-200">{role}</p>
          <p className="text-sm font-semibold">{member.nome}</p>
          {member.curso && (
            <p className="mt-1 text-xs text-white/70">{member.curso}</p>
          )}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {member.periodo ? (
          <span className="rounded-full border border-white/10 px-2 py-1 text-[11px] text-white/65">
            {member.periodo}º período
          </span>
        ) : null}
        {member.maturidade ? (
          <span className="rounded-full border border-white/10 px-2 py-1 text-[11px] text-white/65">
            {member.maturidade.toLowerCase().includes("em desenvolvimento")
              ? member.maturidade.split(" ").slice(0, 2).join(" ")
              : member.maturidade.split(" ")[0]}
          </span>
        ) : null}
      </div>
    </button>
  );
}
export function OrganogramSection({ members }: OrganogramSectionProps) {
  const nodes = useMemo<OrganogramNode[]>(() => {
    const corpLeaders = members
      .filter((member) => {
        const status = normalizeStatus(member.status);
        return status === "presidente" || status === "vice-presidente";
      })
      .map((member) => ({
        member,
        role: roleLabel(member.status),
      }))
      .sort((a, b) => sortByName(a.member, b.member));

    const secretaries = members
      .filter(
        (member) =>
          member.areasAtuacao.includes("Secr.Geral") ||
          normalizeStatus(member.status).startsWith("secret"),
      )
      .map((member) => ({
        member,
        role: "Secretário",
      }))
      .sort((a, b) => sortByName(a.member, b.member));

    const directorates = [...new Set(members.flatMap((m) => m.areasAtuacao))]
      .filter(
        (name) => !["Exec", "CORP", "Secr.Geral", "Não Incluso"].includes(name),
      )
      .map((name) => {
        const assignedMembers = members
          .filter((member) => member.areasAtuacao.includes(name))
          .sort(sortByName);

        const directors = assignedMembers.filter((m) =>
          /^diretor(a)?$/.test(normalizeStatus(m.status)),
        );
        return {
          id: name.toLowerCase(),
          name,
          type: "diretoria" as const,
          groups: [
            {
              title: "Direção",
              members: directors.map((member) => ({
                member,
                role: roleLabel(member.status),
              })),
            },
          ],
          effectiveMembers: assignedMembers.filter(
            (m) => !directors.includes(m),
          ),
        };
      })
      .filter(
        (node) => node.groups.length > 0 || node.effectiveMembers.length > 0,
      );

    return [
      {
        id: "corp",
        name: "Diretoria Executiva",
        type: "corp" as const,
        groups: [
          {
            title: "Presidência",
            members: corpLeaders,
          },
          {
            title: "Secretário",
            members: secretaries,
          },
        ].filter((group) => group.members.length > 0),
        effectiveMembers: [],
      },
      ...directorates,
    ];
  }, [members]);

  const [activeMemberSlug, setActiveMemberSlug] = useState<string | null>(null);
  const activeMember = members.find((m) => m.slug === activeMemberSlug);
  return (
    <section className="w-full min-w-0 max-w-6xl mx-auto [overflow-wrap:anywhere]">
      <h1 className="mb-4 text-xl font-semibold">Organograma</h1>
      {nodes.map((node, i) => {
        const leaders = node.groups.flatMap((g) => g.members);
        const Icon = i ? BriefcaseBusiness : Crown;
        return (
          <div
            key={node.id}
            className={
              i
                ? "relative pl-4 pt-4 md:pl-8 before:absolute before:left-1 before:top-0 before:h-full last:before:h-12 before:border-l before:border-violet-400/50 after:absolute after:top-12 after:left-1 after:right-[calc(100%-1rem)] md:after:right-[calc(100%-2rem)] after:border-t after:border-violet-400/50"
                : ""
            }
          >
            <details
              open={!i}
              className={
                "group rounded-2xl border border-white/10 bg-gradient-to-br " +
                CARD_STYLES[i % CARD_STYLES.length]
              }
            >
              <summary className="flex list-none cursor-pointer min-h-16 gap-3 px-3 md:px-5 items-center font-semibold">
                <Icon
                  className={
                    i
                      ? "size-5 shrink-0 text-violet-300"
                      : "size-5 shrink-0 text-amber-300"
                  }
                />
                <span className="min-w-0 flex-1">{node.name}</span>
                <span className="rounded-full bg-white/10 px-2 py-1 text-xs">
                  {leaders.length + node.effectiveMembers.length}
                </span>
                <ChevronDown className="size-5 shrink-0 group-open:rotate-180" />
              </summary>
              <div className="px-3 pb-3 md:px-5 md:pb-5">
                <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                  {leaders.map(({ member, role }) => (
                    <MemberPill
                      key={member.slug}
                      member={member}
                      role={role}
                      accent={!i ? "institutional" : "default"}
                      onClick={() => setActiveMemberSlug(member.slug)}
                    />
                  ))}
                  {!leaders.length && (
                    <p className="text-sm text-muted-foreground">
                      Liderança não informada
                    </p>
                  )}
                </div>
                {!!node.effectiveMembers.length && (
                  <div className="ml-2 border-l border-violet-400/40 pt-3 pl-3">
                    <p className="mb-2 text-xs font-medium text-violet-200">
                      Membros · {node.effectiveMembers.length}
                    </p>
                    <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                      {node.effectiveMembers.map((member) => (
                        <MemberPill
                          key={member.slug}
                          member={member}
                          role="Membro"
                          onClick={() => setActiveMemberSlug(member.slug)}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </details>
          </div>
        );
      })}
      {activeMember ? (
        <MemberProfileModal
          member={activeMember}
          open={Boolean(activeMember)}
          onOpenChange={(open) => {
            if (!open) {
              setActiveMemberSlug(null);
            }
          }}
        />
      ) : null}
    </section>
  );
}
