import { INTRO_DIALOG_MENU_GAP_PX } from '../constants.js';
import { IntroOption, IntroOptions, IntroPanel } from './IntroOptions.js';
import { Checkbox } from './ui/Checkbox.js';

export interface IntroToolOption {
  providerId: string;
  label: string;
  /** Found on this machine: its card says so. */
  detected: boolean;
}

interface IntroToolsProps {
  options: readonly IntroToolOption[];
  picked: Readonly<Record<string, boolean>>;
  onToggle: (providerId: string) => void;
  onContinue: () => void;
}

/**
 * The Intro's tools step: one card per tool (Claude Code, Cursor, Grok),
 * ticked where the server found it on this machine. Continue records the
 * picks; the tour then sets up only the tools picked.
 */
export function IntroTools({ options, picked, onToggle, onContinue }: IntroToolsProps) {
  return (
    <>
      <div
        className="flex flex-wrap items-stretch w-full"
        style={{ gap: INTRO_DIALOG_MENU_GAP_PX }}
      >
        {options.map((option) => (
          <IntroPanel
            key={option.providerId}
            className="flex flex-col flex-1 basis-0 min-w-[150px]"
            data-testid={`intro-tool-${option.providerId}`}
          >
            <Checkbox
              variant="inline"
              className="items-start! text-left"
              boxClassName="mt-5"
              checked={picked[option.providerId] === true}
              onChange={() => onToggle(option.providerId)}
              label={
                <span className="intro-choice-title text-base leading-[22px] text-accent-bright">
                  {option.label}
                </span>
              }
            />
            <p className="text-sm m-0 mt-8">
              {option.detected ? 'Found on this computer.' : 'Not found on this computer.'}
            </p>
          </IntroPanel>
        ))}
      </div>
      <IntroOptions inline>
        <IntroOption kind="primary" forward onClick={onContinue}>
          Continue
        </IntroOption>
      </IntroOptions>
    </>
  );
}
