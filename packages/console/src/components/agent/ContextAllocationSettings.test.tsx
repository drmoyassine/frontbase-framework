// @vitest-environment jsdom
import { useState } from 'react';
import { fireEvent,render,screen } from '@testing-library/react';
import { expect,it } from 'vitest';
import { parseFrontbaseWorkspaceDraft, type WorkspaceContext } from '@frontbase/agent/control-plane';
import { ContextAllocationSettings } from './ContextAllocationSettings';

it('selects Smart by default and edits separate Custom sections without losing other context settings',()=>{
    let state:WorkspaceContext={};
    function Editor(){
        const [value,update]=useState<WorkspaceContext>({role:true,notes:true});
        state=value;
        return <ContextAllocationSettings context={value} onChange={update}/>;
    }
    render(<Editor/>);
    const change=(label:string,value:string)=>fireEvent.change(screen.getByLabelText(label),{target:{value}});
    fireEvent.click(screen.getByText('Context allocation · Smart'));
    expect(screen.getByText(/input stops at/).textContent).toMatch(/2,?458.+3,?072/);
    change('Allocation mode','custom');
    change('Target unit','percent');
    change('Target %','10');
    change('Minimum tokens','100');
    change('Maximum tokens','500');
    fireEvent.click(screen.getByLabelText('Borrow unused room up to the maximum'));
    change('Context section','retrieved');
    change('Priority (0–100)','93');
    change('Next tool result reserve','350');
    expect(state).toMatchObject({role:true,notes:true,allocation:{mode:'custom',toolReserve:350,
        sections:{recent:{percent:10,min:100,max:500,borrow:false},retrieved:{priority:93}}}});
    const draft=parseFrontbaseWorkspaceDraft({name:'A',systemPrompt:'Help',tools:[],skills:[],context:state});
    expect(draft.ok && draft.value.context).toEqual(state);
    change('Allocation mode','smart');
    expect(state).toEqual({role:true,notes:true,allocation:{mode:'smart'}});
});
