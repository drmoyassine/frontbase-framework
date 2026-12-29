import React, {useState} from 'react';
import {CircleHelp} from 'lucide-react';
import {Tooltip, TooltipTrigger, TooltipContent} from './tooltip';
import {Portal} from '@radix-ui/react-tooltip';

// Add a description to an existing focusable control without intercepting clicks.
export function ControlHint({text,children}:{text:string;children:React.ReactElement}){
  return <Tooltip delayDuration={350}>
    <TooltipTrigger asChild>{children}</TooltipTrigger>
    <HintContent text={text}/>
  </Tooltip>;
}

function HintContent({text}:{text:string}){
  return <Portal>
    <TooltipContent sideOffset={7} collisionPadding={12}
      className="z-[100] max-w-[min(20rem,calc(100vw-2rem))] whitespace-normal break-words px-3 py-2 text-sm leading-5">
      {text}
    </TooltipContent>
  </Portal>;
}

// Use for passive labels or metrics. A tap must never activate another action.
export function HelpLabel({label,text,children,className}:{label:string;text:string;children?:React.ReactNode;className?:string}){
  const [open,setOpen]=useState(false);
  return <Tooltip delayDuration={300} open={open} onOpenChange={setOpen}>
    <TooltipTrigger asChild>
      <button type="button" aria-label={label}
        className={'min-h-6 cursor-help rounded-md text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring '+(className??'inline-flex max-w-full items-center gap-1.5')}
        onClick={e=>{e.preventDefault();setOpen(true)}}>
        {children??<><span className="min-w-0 break-words">{label}</span>
          <CircleHelp aria-hidden className="size-3.5 shrink-0 text-muted-foreground"/></>}
      </button>
    </TooltipTrigger>
    <HintContent text={text}/>
  </Tooltip>;
}
