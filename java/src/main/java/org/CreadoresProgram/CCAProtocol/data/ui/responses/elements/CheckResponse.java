package org.CreadoresProgram.CCAProtocol.data.ui.responses.elements;

import lombok.Getter;
import lombok.Setter;

import java.util.ArrayList;
import java.util.List;

@Getter
@Setter
public class CheckResponse {
    @Setter(lombok.AccessLevel.NONE)
    private final List<String> options = new ArrayList<>();
}