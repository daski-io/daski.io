import type { ReactNode } from 'react';
import type { PublicOwnerAction, PublicSkill, ServiceDetail } from '../../lib/api';
import { fileSizeLimit, type FreeSkillFileInput } from '../../lib/fileInputs';
import type { SkillInputs } from '../../lib/listing';

interface SkillRow {
  id: string;
  name: string;
  type: string;
  inputs: ReactNode;
  description: string | null;
  documentationUrl: string | null;
  note?: ReactNode;
}

/** Everything an agent can call: free checks first, then what costs money, then what an owner can do. */
export function ServiceSkillsTable({ service }: { service: ServiceDetail }) {
  const published = (skills: PublicSkill[]) => skills.map((skill): SkillRow => ({
    id: skill.skillId,
    name: skill.name,
    type: skillType(skill),
    inputs: <Inputs inputs={skill.inputs} />,
    description: skill.description,
    documentationUrl: skill.documentationUrl,
  }));
  const free = service.skills.filter((skill) => !skill.paymentRequired);
  const rows: SkillRow[] = [
    ...service.freeSkills.map((skill): SkillRow => ({
      id: skill.skillId,
      name: skill.name,
      type: 'Free check',
      inputs: <GuideInputs href={skill.documentationUrl} />,
      description: skill.description,
      documentationUrl: skill.documentationUrl,
      note: skill.fileInputs.length > 0 ? <FileInputsNote fileInputs={skill.fileInputs} /> : null,
    })),
    ...published(free.filter((skill) => !skill.ownerOnly)),
    ...published(service.skills.filter((skill) => skill.paymentRequired)),
    ...published(free.filter((skill) => skill.ownerOnly)),
    ...service.ownerActions.map((action): SkillRow => ({
      id: action.actionId,
      name: action.name,
      type: ownerType(action),
      inputs: <GuideInputs href={action.documentationUrl} />,
      description: action.description,
      documentationUrl: action.documentationUrl,
    })),
  ];
  return (
    <div className="t-box">
      <table className="t">
        <thead>
          <tr>
            <th scope="col" style={{ width: '40%' }}>Skill</th>
            <th scope="col" style={{ width: '22%' }}>Type</th>
            <th scope="col" style={{ width: '38%' }}>Inputs</th>
          </tr>
        </thead>
        {rows.map((row) => (
          <tbody key={`${row.type}:${row.id}`} className="t-skill">
            <tr>
              <th scope="row">{row.name}<small>{row.id}</small></th>
              <td>{row.type}</td>
              <td>{row.inputs}</td>
            </tr>
            <tr>
              <td colSpan={3}>
                <details>
                  <summary>What it does</summary>
                  <p>{row.description ?? 'The provider has not published a description for this skill.'}</p>
                  {row.note}
                  {row.documentationUrl && (
                    <a href={row.documentationUrl} target="_blank" rel="noreferrer">Skill guide ↗</a>
                  )}
                </details>
              </td>
            </tr>
          </tbody>
        ))}
      </table>
    </div>
  );
}

// A destructive action asks the owner to confirm a staged request first.
export function ownerType(action: Pick<PublicOwnerAction, 'destructive'>): string {
  return action.destructive ? 'Owner, free, destructive' : 'Owner, free';
}

export function skillType(
  skill: Pick<PublicSkill, 'paymentRequired' | 'acceptingNewOrders' | 'ownerOnly' | 'destructive'>,
): string {
  if (skill.paymentRequired) return skill.acceptingNewOrders ? 'Paid' : 'Paid, paused';
  return skill.ownerOnly ? ownerType(skill) : 'Free check';
}

// The gateway publishes no input schema for these; the skill's own guide lists them.
function GuideInputs({ href }: { href: string | null }) {
  return href
    ? <a href={href} target="_blank" rel="noreferrer">See the skill guide ↗</a>
    : <>Not published</>;
}

function Inputs({ inputs }: { inputs: SkillInputs }) {
  if (inputs.required.length + inputs.optional.length === 0) return <>None</>;
  return (
    <>
      {inputs.required.length > 0 && <code>{inputs.required.join(', ')}</code>}
      {inputs.optional.length > 0 && <small>optional: {inputs.optional.join(', ')}</small>}
    </>
  );
}

// A free skill that also takes the file itself: each field, what it accepts, and the two ways to send the file.
function FileInputsNote({ fileInputs }: { fileInputs: FreeSkillFileInput[] }) {
  return (
    <>
      {fileInputs.map((input) => (
        <p key={input.field}>
          {'File upload: '}<code>{input.field}</code>
          {` takes an HTTPS link to the file or the file itself (${input.mediaTypes.join(', ')}; up to ${fileSizeLimit(input.maxBytes)}).`}
        </p>
      ))}
      <p>
        {'Attach the file to the '}<code>daski_call_free_skill</code>
        {' MCP tool, or use '}<code>daski free-skill --file</code>{'.'}
      </p>
    </>
  );
}
